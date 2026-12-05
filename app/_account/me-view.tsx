"use client";

import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type CSSProperties, type ReactNode } from "react";
import { ADMIN_TOOLS } from "../_admin/admin";
import { hasInk } from "../_drawing/drawing";
import { HomeButton } from "../_inventory/card-grid";
import { useInventory } from "../_inventory/inventory";
import { PinnedCard } from "../_inventory/plant-card";
import { useResetOnLeave } from "../_lib/reset-on-leave";
import { useHydrated } from "../_lib/stores";
import { adminForgetAccount, continueWithGoogle, createAccount, pinSlot, setPinned, useAccount, USERNAME_MAX, type Account } from "./account";
import { nameCheckText, useNameCheck } from "./name-check";
import { SignaturePad, SignatureTools, useSignatureDraft } from "./signature-pad";

/** Join dates as in the design: 12.12.2026. */
export function formatDate(time: number) {
  const date = new Date(time);
  return [date.getDate(), date.getMonth() + 1].map((part) => String(part).padStart(2, "0")).join(".") + `.${date.getFullYear()}`;
}

/** The boxed back arrow at the top left: back where the player came from, or home. */
export function BackButton({ onClick }: { onClick?: () => void }) {
  const router = useRouter();
  function back() {
    if (window.history.length > 1) router.back();
    else router.push("/");
  }
  return (
    <button aria-label="Back" className="icon-button" onClick={onClick ?? back} type="button">
      <Image alt="" height={15} src="/figma/plant-new/undo.svg" width={16} />
    </button>
  );
}

function Toolbar({ children }: { children: ReactNode }) {
  return <div className="me-toolbar">{children}</div>;
}

/**
 * The Me page: a guest sees Sign up / Login (then Fill in some details for a
 * new account); a signed-in player sees their profile.
 */
export function MeView() {
  const hydrated = useHydrated();
  const account = useAccount();
  const [step, setStep] = useState<"start" | "details">("start");
  // Coming back starts from the top: Sign up / Login, nothing half-filled.
  useResetOnLeave(() => setStep("start"));

  // The account is only known in the browser; show nothing rather than flash the wrong screen.
  if (!hydrated) return <div className="me-page" />;
  if (account) return <Profile account={account} />;
  if (step === "details") return <FillDetails onBack={() => setStep("start")} />;
  return <SignUp onNewAccount={() => setStep("details")} />;
}

function SignUp({ onNewAccount }: { onNewAccount: () => void }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);

  async function google() {
    setBusy(true);
    try {
      // Pretend for now: no Google. A returning player is signed straight
      // back in (and this page turns into their profile).
      if ((await continueWithGoogle()) === "new") onNewAccount();
    } finally {
      setBusy(false);
    }
  }

  function notNow() {
    if (window.history.length > 1) router.back();
    else router.push("/");
  }

  return (
    <div className="me-page me-signup">
      <Toolbar>
        <BackButton />
        <HomeButton />
      </Toolbar>
      <div className="me-signup-body">
        <h2 className="me-signup-title">Sign up / Login</h2>
        <p className="me-signup-text">Create an account to keep progress and access more features</p>
        <div className="me-google-area">
          {/* Doodles standing on the button; their stems run down behind it. */}
          <Image alt="" className="me-doodle me-doodle-flowers" height={100} priority src="/figma/me/plant-flowers.svg" width={98} />
          <Image alt="" className="me-doodle me-doodle-clouds" height={84} priority src="/figma/me/plant-clouds.svg" width={119} />
          <Image alt="" className="me-doodle me-doodle-grass" height={90} priority src="/figma/me/plant-grass.svg" width={101} />
          <button aria-busy={busy} className="me-google" disabled={busy} onClick={google} type="button">
            <Image alt="" className="me-google-logo" height={24} src="/figma/me/google.svg" width={24} />
            <span>Continue with Google</span>
          </button>
        </div>
        <button className="me-not-now" onClick={notNow} type="button">
          not now
        </button>
      </div>
      {/* Greyed until there's an info screen for it. */}
      <button className="me-unlocks" disabled type="button">
        What Unlocks
      </button>
    </div>
  );
}

function FillDetails({ onBack }: { onBack: () => void }) {
  const [name, setName] = useState("");
  const check = useNameCheck(name);
  const draft = useSignatureDraft();
  const [locked, setLocked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  // A signature is required (donating needs one), and Lock says it's finished.
  const inked = hasInk(draft.strokes);
  const canCreate = check === "available" && inked && locked && !busy;

  async function create(event: React.FormEvent) {
    event.preventDefault();
    if (!canCreate) return;
    setBusy(true);
    setFailed(false);
    try {
      await createAccount(name, draft.strokes);
      // Signed in: the Me page turns into the new profile.
    } catch {
      setFailed(true);
      setBusy(false);
    }
  }

  return (
    <form className="me-page me-details" onSubmit={create}>
      <Toolbar>
        <BackButton onClick={onBack} />
        <HomeButton />
      </Toolbar>
      <h2 className="me-details-title">Fill in some details</h2>
      <label className="me-details-label" htmlFor="me-username">
        What do we call you?
      </label>
      <input
        autoCapitalize="none"
        autoComplete="off"
        autoCorrect="off"
        className="me-details-input"
        enterKeyHint="done"
        id="me-username"
        maxLength={USERNAME_MAX}
        onChange={(event) => setName(event.target.value.trim())}
        onKeyDown={(event) => {
          // Enter just puts the keyboard away; Create Account is its own button.
          if (event.key !== "Enter") return;
          event.preventDefault();
          event.currentTarget.blur();
        }}
        placeholder="Give a username..."
        spellCheck={false}
        type="text"
        value={name}
      />
      <p aria-live="polite" className="me-details-status">
        {failed ? "couldn't create, try again" : nameCheckText(check)}
      </p>
      <p className="me-details-label me-details-sign-label">Signature here :</p>
      <div className="me-details-pad">
        <SignaturePad draft={draft} locked={locked} />
      </div>
      <SignatureTools draft={draft} locked={locked}>
        <button aria-pressed={locked} className="creator-button creator-text-button me-lock" disabled={!inked} onClick={() => setLocked(!locked)} type="button">
          {/* Greyed "Locked" while locked; tapping it unlocks. */}
          {locked ? "Locked" : "Lock"}
        </button>
      </SignatureTools>
      <button aria-busy={busy} className="me-create" disabled={!canCreate} type="submit">
        Create Account
      </button>
    </form>
  );
}

function Profile({ account }: { account: Account }) {
  const router = useRouter();
  const plants = useInventory();
  // The pinned slot showing Replace and Remove.
  const [selected, setSelected] = useState<number | null>(null);
  useResetOnLeave(() => setSelected(null));
  // Only originals can be pinned; a deleted plant leaves its slot empty.
  const pins = account.pinned.map((id) => plants.find((plant) => plant.id === id && plant.artist === null) ?? null);

  function choosePlant(slot: number) {
    setSelected(null);
    pinSlot.set(slot);
    router.push("/me/pin");
  }

  return (
    <div className="me-page me-profile">
      <Toolbar>
        <BackButton />
        <span className="me-toolbar-end">
          <HomeButton />
          <Link aria-label="Settings" className="icon-button" href="/me/settings">
            <Image alt="" height={22} src="/figma/me/settings.svg" width={22} />
          </Link>
        </span>
      </Toolbar>
      <p className="me-joined">
        <span className="sr-only">Joined </span>
        {formatDate(account.createdAt)}
      </p>
      {/* About 13 letters fit on the rule at full size; longer names shrink to fit. */}
      <h2 className="me-username" style={{ "--fit": Math.min(1, 13 / account.username.length) } as CSSProperties}>
        {account.username}
      </h2>
      <p className="me-pinned-label">pinned:</p>
      <ul className="me-pins">
        {pins.map((plant, slot) => (
          <li className={selected === slot ? "me-pin is-selected" : "me-pin"} key={slot}>
            {plant && selected === slot ? (
              // The tapped card turns into its buttons, like cards elsewhere.
              <div aria-label={`“${plant.name}”`} className="me-pin-actions" role="group">
                <button autoFocus className="me-pin-replace" onClick={() => choosePlant(slot)} type="button">
                  Replace
                </button>
                <button
                  className="me-pin-remove"
                  onClick={() => {
                    setPinned(slot, null);
                    setSelected(null);
                  }}
                  type="button"
                >
                  Remove
                </button>
              </div>
            ) : plant ? (
              <button className="inventory-card-button" onClick={() => setSelected(slot)} type="button">
                <PinnedCard plant={plant} />
              </button>
            ) : (
              <button aria-label="Pin a plant" className="me-pin-empty" onClick={() => choosePlant(slot)} type="button">
                +
              </button>
            )}
          </li>
        ))}
      </ul>
      <Link className="me-view-garden" href="/">
        View Garden
      </Link>
      {/* While a pinned card shows its buttons, tapping anywhere else cancels. */}
      {selected !== null ? <div aria-hidden className="inventory-veil" onClick={() => setSelected(null)} /> : null}
      {ADMIN_TOOLS ? (
        <div className="admin-bar admin-me">
          <span className="admin-bar-title">Admin</span>
          <button className="admin-bar-button" onClick={adminForgetAccount} type="button">
            Forget account
          </button>
        </div>
      ) : null}
    </div>
  );
}
