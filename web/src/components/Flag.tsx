type FlagProps = { code: string };

const box = {
  width: 20,
  height: 14,
  display: "block",
  borderRadius: 2,
  flex: "0 0 auto",
} as const;

export function Flag({ code }: FlagProps) {
  if (code === "en") {
    return (
      <svg viewBox="0 0 60 30" width="20" height="14" aria-hidden="true" overflow="hidden" style={box}>
        <rect width="60" height="30" fill="#012169" />
        <path d="M0,0 L60,30 M60,0 L0,30" stroke="#fff" strokeWidth="6" />
        <path d="M0,0 L60,30 M60,0 L0,30" stroke="#C8102E" strokeWidth="4" />
        <path d="M30,0 V30 M0,15 H60" stroke="#fff" strokeWidth="10" />
        <path d="M30,0 V30 M0,15 H60" stroke="#C8102E" strokeWidth="6" />
      </svg>
    );
  }
  if (code === "th") {
    return (
      <svg viewBox="0 0 60 40" width="20" height="14" aria-hidden="true" style={box}>
        <rect width="60" height="40" fill="#A51931" />
        <rect y="6.67" width="60" height="26.66" fill="#F4F5F8" />
        <rect y="13.33" width="60" height="13.34" fill="#2D2A4A" />
      </svg>
    );
  }
  if (code === "zh") {
    return (
      <svg viewBox="0 0 30 20" width="20" height="14" aria-hidden="true" style={box}>
        <rect width="30" height="20" fill="#DE2910" />
        <polygon fill="#FFDE00" points="6,2.2 7.05,5.35 10.35,5.35 7.68,7.3 8.7,10.45 6,8.5 3.3,10.45 4.32,7.3 1.65,5.35 4.95,5.35" />
        <polygon fill="#FFDE00" points="11.2,1.6 11.55,2.55 12.55,2.55 11.75,3.15 12.05,4.1 11.2,3.5 10.35,4.1 10.65,3.15 9.85,2.55 10.85,2.55" />
        <polygon fill="#FFDE00" points="13.2,3.6 13.55,4.55 14.55,4.55 13.75,5.15 14.05,6.1 13.2,5.5 12.35,6.1 12.65,5.15 11.85,4.55 12.85,4.55" />
        <polygon fill="#FFDE00" points="13.2,6.6 13.55,7.55 14.55,7.55 13.75,8.15 14.05,9.1 13.2,8.5 12.35,9.1 12.65,8.15 11.85,7.55 12.85,7.55" />
        <polygon fill="#FFDE00" points="11.2,8.4 11.55,9.35 12.55,9.35 11.75,9.95 12.05,10.9 11.2,10.3 10.35,10.9 10.65,9.95 9.85,9.35 10.85,9.35" />
      </svg>
    );
  }
  if (code === "fr") {
    return (
      <svg viewBox="0 0 60 40" width="20" height="14" aria-hidden="true" style={box}>
        <rect width="20" height="40" fill="#002395" />
        <rect x="20" width="20" height="40" fill="#fff" />
        <rect x="40" width="20" height="40" fill="#ED2939" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 60 40" width="20" height="14" aria-hidden="true" style={box}>
      <rect width="60" height="40" rx="3" fill="#5c6b7a" />
      <circle cx="30" cy="20" r="9" fill="none" stroke="#fff" strokeWidth="2" />
      <path d="M21,20 h18 M30,11 v18" fill="none" stroke="#fff" strokeWidth="1.5" />
    </svg>
  );
}
