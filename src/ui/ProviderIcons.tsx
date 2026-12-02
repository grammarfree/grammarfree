import type { ProviderKind } from '../core/types';

/** Clean, recognizable inline brand/provider icons for everyday users. */
export function ProviderIcon({ kind, size = 18 }: { kind: ProviderKind; size?: number }) {
  switch (kind) {
    case 'chatgpt':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <rect width="24" height="24" rx="6" fill="#10a37f" />
          <path
            d="M12 6.4c1.5 0 2.8.8 3.5 2.1a3.7 3.7 0 0 1 2.2 4.6 3.7 3.7 0 0 1-1.9 4.2 3.7 3.7 0 0 1-4.8.4 3.7 3.7 0 0 1-4.7-1.6 3.7 3.7 0 0 1 .4-4.8 3.7 3.7 0 0 1 1.7-4.3c.7-.4 1.6-.6 2.6-.6h1z"
            stroke="#fff"
            stroke-width="1.5"
            stroke-linejoin="round"
          />
          <circle cx="12" cy="12" r="2.2" fill="#fff" />
        </svg>
      );
    case 'gemini':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <rect width="24" height="24" rx="6" fill="#4285f4" />
          <path
            d="M12 5.2c.5 3.7 3.1 6.3 6.8 6.8-3.7.5-6.3 3.1-6.8 6.8-.5-3.7-3.1-6.3-6.8-6.8 3.7-.5 6.3-3.1 6.8-6.8Z"
            fill="#fff"
          />
        </svg>
      );
    case 'anthropic':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <rect width="24" height="24" rx="6" fill="#d97757" />
          <path
            d="M13.6 7h2.1l3.6 10h-2.1l-.7-2.2h-3.7L12 17H9.9l3.7-10Zm-.1 6h2.4l-1.2-3.7L13.5 13ZM7.2 7h2L6.9 17h-2L7.2 7Z"
            fill="#fff"
          />
        </svg>
      );
    case 'chrome-ai':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <rect width="24" height="24" rx="6" fill="#1a73e8" />
          <circle cx="12" cy="12" r="6.2" stroke="#fff" stroke-width="1.6" />
          <circle cx="12" cy="12" r="2.4" fill="#fff" />
          <path d="M12 9.6h5.8M9.9 13.2 7 8.2M14.1 13.2l-2.9 5" stroke="#fff" stroke-width="1.4" stroke-linecap="round" />
        </svg>
      );
    case 'ollama':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <rect width="24" height="24" rx="6" fill="#2b2a22" />
          <path
            d="M8.5 7.5c0-1.2 1-2 1.8-1l.9 1.6h1.6l.9-1.6c.8-1 1.8-.2 1.8 1v3.8c1 .7 1.5 1.8 1.5 3.1 0 2.3-2.2 4.1-5 4.1s-5-1.8-5-4.1c0-1.3.5-2.4 1.5-3.1V7.5Z"
            stroke="#fff"
            stroke-width="1.5"
            stroke-linejoin="round"
          />
          <circle cx="10.2" cy="13.2" r="0.9" fill="#fff" />
          <circle cx="13.8" cy="13.2" r="0.9" fill="#fff" />
        </svg>
      );
    case 'lmstudio':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <rect width="24" height="24" rx="6" fill="#5c4dff" />
          <path d="M6.5 9.2 12 6l5.5 3.2v5.6L12 18l-5.5-3.2V9.2Z" stroke="#fff" stroke-width="1.6" stroke-linejoin="round" />
          <path d="M12 12v6M12 12l5.5-2.8M12 12 6.5 9.2" stroke="#fff" stroke-width="1.4" stroke-linecap="round" />
        </svg>
      );
    case 'openai-compatible':
    default:
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <rect width="24" height="24" rx="6" fill="#4f566b" />
          <path d="M9.5 8.5v3M14.5 8.5v3M8 11.5h8v1.3a4 4 0 0 1-8 0v-1.3ZM12 16.8V19" stroke="#fff" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" />
        </svg>
      );
  }
}
