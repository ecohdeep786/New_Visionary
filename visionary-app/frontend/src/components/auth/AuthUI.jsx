import { Loader2, ArrowLeft, ChevronDown, CircleUserRound } from "lucide-react";
import { useEffect, useId, useState } from "react";
import { Link } from "react-router-dom";

/* ── Shared classes · CTA law (FAP-42): 44px fill, 17px/-0.011em/500, pill 980, ring #0066cc.
     C1 (FAP-49) — auth joins the one system: the primary submit is the ink pill
     (#1d1d1f, hover #272729, pressed #18181a), replacing FAP-42's commerce fill;
     outline = ink on line #d2d2d7; error red is #e30000 everywhere in auth.
     C2 (FAP-50) — onboarding joins the same law: the Continue/Start submits and
     the getting-started primary ride primaryBtnAutoClass verbatim. ── */

export const primaryBtnClass =
  "w-full h-11 bg-[#1d1d1f] text-white rounded-full text-[17px] font-medium tracking-[-0.011em] hover:bg-[#272729] active:scale-[0.98] active:bg-[#18181a] transition-all duration-200 disabled:opacity-60 disabled:active:scale-100 flex items-center justify-center gap-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0066cc] focus-visible:ring-offset-2";

export const primaryBtnAutoClass =
  "h-11 px-[21px] bg-[#1d1d1f] text-white rounded-full text-[17px] font-medium tracking-[-0.011em] hover:bg-[#272729] active:scale-[0.98] active:bg-[#18181a] transition-all duration-200 disabled:opacity-60 disabled:active:scale-100 flex items-center justify-center gap-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0066cc] focus-visible:ring-offset-2";

export const outlineBtnClass =
  "w-full h-11 bg-white text-[#1d1d1f] rounded-full text-[17px] font-medium tracking-[-0.011em] border border-[#d2d2d7] hover:bg-[#f5f5f7] transition-colors duration-200 flex items-center justify-center gap-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0066cc] focus-visible:ring-offset-2";

/* ── Primitives ── */

export function Spinner({ className = "w-4 h-4" }) {
  return <Loader2 aria-hidden="true" className={`${className} animate-spin`} />;
}

export function AccountAddress({ email, onChange, disabled }) {
  return <button type="button" disabled={disabled} className="identity-edit-address" onClick={onChange}>
    <CircleUserRound size={20} aria-hidden="true" />
    <bdi>{email}</bdi>
    <span>Change<span className="sr-only"> email address</span></span>
  </button>;
}

export function AuthDivider() {
  return <div className="identity-divider">or</div>;
}

export function BackButton({ onClick = undefined, to = undefined, label = "Back", disabled = false }) {
  const className = "identity-back";
  if (to) {
    return (
      <Link to={to} className={className}>
        <ArrowLeft size={16} aria-hidden="true" /> {label}
      </Link>
    );
  }
  return (
    <button type="button" onClick={onClick} disabled={disabled} className={className}>
      <ArrowLeft size={16} aria-hidden="true" /> {label}
    </button>
  );
}

/* ── Action row: secondary link left, primary button right ── */

export function ActionRow({ left = null, children = null }) {
  return (
    <div className="flex items-center justify-between gap-4">
      <div>{left}</div>
      <div>{children}</div>
    </div>
  );
}

/* ── Phone input with country code selector ── */

const countryCodes = [
  { code: "+1", flag: "🇺🇸" },
  { code: "+44", flag: "🇬🇧" },
  { code: "+91", flag: "🇮🇳" },
  { code: "+92", flag: "🇵🇰" },
  { code: "+880", flag: "🇧🇩" },
  { code: "+86", flag: "🇨🇳" },
  { code: "+81", flag: "🇯🇵" },
  { code: "+49", flag: "🇩🇪" },
  { code: "+33", flag: "🇫🇷" },
  { code: "+61", flag: "🇦🇺" },
  { code: "+971", flag: "🇦🇪" },
  { code: "+62", flag: "🇮🇩" },
  { code: "+55", flag: "🇧🇷" },
  { code: "+27", flag: "🇿🇦" },
];

export function PhoneInput({ label = "Phone number", value = "", onChange = () => {}, autoFocus = false, required = false }) {
  const [countryCode, setCountryCode] = useState("+1");
  const [phoneNumber, setPhoneNumber] = useState("");
  const [focused, setFocused] = useState(false);
  const floated = focused || (phoneNumber && phoneNumber.length > 0);

  const handlePhoneChange = (e) => {
    const num = e.target.value;
    setPhoneNumber(num);
    onChange(`${countryCode} ${num}`);
  };

  const handleCountryChange = (e) => {
    const code = e.target.value;
    setCountryCode(code);
    onChange(`${code} ${phoneNumber}`);
  };

  return (
    <div className="flex gap-2">
      <div className="relative shrink-0">
        <select
          value={countryCode}
          onChange={handleCountryChange}
          className="h-14 pl-3 pr-7 rounded-lg border border-[#d2d2d7] text-sm text-[#1d1d1f] bg-white outline-none appearance-none cursor-pointer focus:border-[#0066cc]"
        >
          {countryCodes.map((c) => (
            <option key={c.code} value={c.code}>{c.flag} {c.code}</option>
          ))}
        </select>
        <ChevronDown className="absolute right-1.5 top-1/2 -translate-y-1/2 w-4 h-4 text-[#6e6e73] pointer-events-none" />
      </div>
      <div className={`relative flex-1 rounded-lg border transition-colors ${focused ? "border-[#0066cc]" : "border-[#d2d2d7]"}`}>
        <input
          type="tel"
          autoFocus={autoFocus}
          placeholder=""
          value={phoneNumber}
          onChange={handlePhoneChange}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          required={required}
          className="w-full h-14 px-4 pt-4 bg-transparent text-sm text-[#1d1d1f] outline-none"
        />
        <label
          className={`absolute left-3 transition-all duration-150 pointer-events-none bg-white px-1 ${
            floated
              ? "top-0 -translate-y-1/2 text-xs text-[#0066cc]"
              : "top-1/2 -translate-y-1/2 text-sm text-[#6e6e73]"
          }`}
        >
          {label}
        </label>
      </div>
    </div>
  );
}

/* ── Floating-label password field + Show password checkbox ── */

export function GooglePasswordField({
  children = null,
  label = "",
  placeholder = "",
  value = "",
  onChange = () => {},
  autoFocus = false,
  autoComplete = "current-password",
  required = false,
  disabled = false,
  invalid = false,
  describedBy = undefined,
  inputRef = undefined,
}) {
  const [showPassword, setShowPassword] = useState(false);
  // A new attempt starts private, even if the last password was revealed.
  useEffect(() => {
    if (invalid && !value) setShowPassword(false);
  }, [invalid, value]);
  return (
    <div>
      <InputField label={label || placeholder || "Password"} type={showPassword ? "text" : "password"}
        name="password" inputRef={inputRef} value={value} onChange={onChange} autoFocus={autoFocus}
        autoComplete={autoComplete} required={required} disabled={disabled} invalid={invalid} describedBy={describedBy} />
      {children}
      <label className="identity-show-password">
        <input type="checkbox" checked={showPassword} disabled={disabled}
          onChange={event => setShowPassword(event.target.checked)} className="w-4 h-4 accent-[#0066cc]" />
        Show password
      </label>
    </div>
  );
}

/* ── Floating-label input (Google style) ── */

export function InputField({
  label = "",
  placeholder = "",
  type = "text",
  name = undefined,
  value = "",
  onChange = () => {},
  autoFocus = false,
  autoComplete = "off",
  required = false,
  disabled = false,
  invalid = false,
  describedBy = undefined,
  inputRef = undefined,
}) {
  const inputId = useId();
  const [focused, setFocused] = useState(false);
  const displayLabel = label || placeholder;
  const floated = focused || (value && value.length > 0);

  return (
    <div className={`auth-field relative rounded-lg border transition-colors ${focused ? "border-[#0066cc]" : "border-[#d2d2d7]"}`}>
      <label
        htmlFor={inputId}
        className={`auth-field-label absolute left-3 transition-all duration-150 pointer-events-none bg-white px-1 ${
          floated
            ? "top-0 -translate-y-1/2 text-xs text-[#0066cc]"
            : "top-1/2 -translate-y-1/2 text-sm text-[#6e6e73]"
        }`}
      >
        {displayLabel}
      </label>
      <input
        id={inputId}
        ref={inputRef}
        name={name || (type === "email" ? "email" : undefined)}
        type={type}
        autoFocus={autoFocus}
        autoComplete={autoComplete}
        placeholder=""
        value={value}
        onChange={onChange}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        required={required}
        disabled={disabled}
        aria-invalid={invalid || undefined}
        aria-describedby={describedBy}
        className="auth-field-input w-full h-14 px-4 pt-4 bg-transparent text-sm text-[#1d1d1f] outline-none"
      />
    </div>
  );
}
