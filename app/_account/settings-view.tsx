"use client";

import Image from "next/image";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { hasInk } from "../_drawing/drawing";
import { useResetOnLeave } from "../_lib/reset-on-leave";
import { reduceMotionSetting, useMotionReduced } from "../_lib/motion";
import { useHydrated } from "../_lib/stores";
import { NAME_CHANGES, signOut, updateProfile, useAccount, USERNAME_MAX, type Account } from "./account";
import { BackButton, formatDate } from "./me-view";
import { nameCheckText, useNameCheck } from "./name-check";
import { signatureUrl } from "./signature";
import { SignaturePad, SignatureTools, useSignatureDraft } from "./signature-pad";

/**
 * Settings, from the profile's gear: your name and signature (edited in a
 * pop-up), the game settings, and signing out. The nav is locked here, so the
 * back arrow is the way out.
 */
export function SettingsView({ version }: { version: string }) {
  const router = useRouter();
  const hydrated = useHydrated();
  const account = useAccount();
  const reduced = useMotionReduced();
  const [editing, setEditing] = useState(false);
  // The pop-up's top: just above the Name row, which it covers.
  const [editTop, setEditTop] = useState(0);
  const nameRowRef = useRef<HTMLButtonElement>(null);
  useResetOnLeave(() => setEditing(false));

  function edit() {
    setEditTop((nameRowRef.current?.offsetTop ?? 150) - 3);
    setEditing(true);
  }

  // Signed out (or never signed in): settings belong to an account.
  useEffect(() => {
    if (hydrated && !account) router.replace("/me");
  }, [hydrated, account, router]);

  function leave() {
    if (window.history.length > 1) router.back();
    else router.replace("/me");
  }

  if (!hydrated || !account) return <div className="me-page" />;
  const canRename = account.nameChangesLeft > 0;

  return (
    <div className="me-page me-settings">
      {/* Behind the pop-up, nothing can be reached, by tap or by keyboard. */}
      <div className="me-settings-body" inert={editing}>
        <div className="me-toolbar">
          <BackButton onClick={leave} />
        </div>
        <p className="me-signed-in">Signed in as : {account.email}</p>
        <div className="me-you">
          <h2 className="me-heading">You</h2>
          <span className={canRename ? "me-changes" : "me-changes is-used-up"}>
            {account.nameChangesLeft}/{NAME_CHANGES} name changes left
          </span>
          <button aria-label="Edit name and signature" className="me-edit-button" onClick={edit} type="button">
            <Image alt="" height={22} src="/figma/me/pencil.svg" width={22} />
          </button>
        </div>
        <button className="me-row" onClick={edit} ref={nameRowRef} type="button">
          <span>Name :</span>
          <span className="me-row-value">{account.username}</span>
        </button>
        <button className="me-row me-row-sign" onClick={edit} type="button">
          <span>Signature :</span>
          {/* Fitted to the slot, which (like the red box in the design) is never drawn. */}
          <span className="me-sign-slot">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img alt="Your signature" draggable={false} src={signatureUrl(account.signature)} />
          </span>
        </button>

        <h2 className="me-heading me-game">Game</h2>
        {/* No sounds yet, so Mute Audio waits, greyed. */}
        <Toggle caption="Mutes all game audio" checked={false} disabled label="Mute Audio" onChange={() => undefined} />
        <Toggle caption="Gets rid of garden ambiance and spin effects" checked={reduced} label="Reduce Motion" onChange={(checked) => reduceMotionSetting.set(checked)} />
        {/* Greyed until there's a guide. */}
        <button className="me-guide" disabled type="button">
          Open Guide
        </button>

        <div className="me-settings-foot">
          <p className="me-joined-date">Joined date : {formatDate(account.createdAt)}</p>
          <button className="me-sign-out" onClick={signOut} type="button">
            Sign out
          </button>
          <span className="me-version">version {version}</span>
        </div>
      </div>

      {editing ? <EditPopup account={account} onClose={() => setEditing(false)} top={editTop} /> : null}
    </div>
  );
}

function Toggle({ caption, checked, disabled = false, label, onChange }: { caption: string; checked: boolean; disabled?: boolean; label: string; onChange: (checked: boolean) => void }) {
  return (
    <label className={disabled ? "me-toggle is-disabled" : "me-toggle"}>
      <span className="me-toggle-label">{label}</span>
      <input checked={checked} className="sr-only" disabled={disabled} onChange={(event) => onChange(event.target.checked)} type="checkbox" />
      <span aria-hidden className="me-toggle-box">
        {checked ? <Image alt="" height={16} src="/figma/me/tick.svg" width={16} /> : null}
      </span>
      <span className="me-toggle-caption">{caption}</span>
    </label>
  );
}

/**
 * The pop-up for a new name and signature, over the rows it edits. Nothing
 * else can be tapped while it's open. The name is greyed out once both name
 * changes are used; the signature can always change.
 */
function EditPopup({ account, onClose, top }: { account: Account; onClose: () => void; top: number }) {
  const [name, setName] = useState(account.username);
  const canRename = account.nameChangesLeft > 0;
  const check = useNameCheck(name, account.username);
  const draft = useSignatureDraft(account.signature);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const nameChanged = name !== account.username;
  const signatureChanged = draft.strokes !== account.signature;
  const canSave = !busy && hasInk(draft.strokes) && (!nameChanged || check === "available") && (nameChanged || signatureChanged);

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape" && !busy) onClose();
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [busy, onClose]);

  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (!canSave) return;
    setBusy(true);
    setFailed(false);
    try {
      await updateProfile({ username: nameChanged ? name : undefined, signature: signatureChanged ? draft.strokes : undefined });
      onClose();
    } catch {
      setFailed(true);
      setBusy(false);
    }
  }

  return (
    <>
      {/* Covers the whole screen, nav included: only the pop-up can be tapped. */}
      <div aria-hidden className="me-veil" />
      <form aria-label="Edit name and signature" aria-modal className="me-edit" onSubmit={save} role="dialog" style={{ top }}>
        <input
          aria-label="Username"
          autoCapitalize="none"
          autoComplete="off"
          autoCorrect="off"
          className="me-edit-input"
          disabled={!canRename || busy}
          enterKeyHint="done"
          maxLength={USERNAME_MAX}
          onChange={(event) => setName(event.target.value.trim())}
          onKeyDown={(event) => {
            if (event.key !== "Enter") return;
            event.preventDefault();
            event.currentTarget.blur();
          }}
          spellCheck={false}
          type="text"
          value={name}
        />
        <p aria-live="polite" className="me-edit-status">
          {failed ? "couldn't save, try again" : canRename ? nameCheckText(check) : "no name changes left"}
        </p>
        <div className="me-edit-pad">
          <SignaturePad draft={draft} locked={busy} />
        </div>
        <SignatureTools draft={draft} locked={busy} />
        <div className="me-edit-buttons">
          <button className="me-edit-cancel" disabled={busy} onClick={onClose} type="button">
            Cancel
          </button>
          <button aria-busy={busy} className="me-edit-save" disabled={!canSave} type="submit">
            Save
          </button>
        </div>
      </form>
    </>
  );
}
