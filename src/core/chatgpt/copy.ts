/*
  Words the pages use about ChatGPT sign-in. They live apart from the components
  so a test can hold them to OpenAI's naming: only the real OAuth flow is
  "Continue with ChatGPT"; an API key is never called a ChatGPT sign-in.
  https://developers.openai.com/siwc/ui-ux-guidelines
*/
export const SIGN_IN_LABEL = 'Continue with ChatGPT';
export const RECOMMENDED_TITLE = 'ChatGPT';
export const SIGN_IN_HELP =
  'Opens ChatGPT in a new tab. Sign in and approve grammarfree, then come back. Your plan pays for the checks, with no API key.';
export const SIGN_IN_PRIVACY =
  'grammarfree gets no access to your chats. Your text goes from this browser straight to OpenAI, and the sign-in stays in this browser.';
export const OTHER_WAYS = 'Other ways to connect';
export const API_KEY_TITLE = 'OpenAI API key';
export const API_KEY_DESC =
  'Paste a key from the OpenAI platform. It is billed by API usage and is separate from a ChatGPT plan.';
export const API_KEY_CREATE = 'Create an OpenAI API key';
export const PLAN_NOT_APPROVED =
  "You're signed in, but plan usage wasn't approved. Continue with ChatGPT again and allow it, or use an API key under Other ways to connect.";
export const NOT_REVOKED =
  "Signed out here, but OpenAI couldn't confirm it. To be sure, disconnect grammarfree in ChatGPT settings.";
