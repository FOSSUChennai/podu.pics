export const REASONS = {
  nudity: 'Nudity or sexual content',
  child: 'A child is being harmed',
  violence: 'Violence or threats',
  privacy: 'A photo of me, without my okay',
  copyright: 'My work, without my okay',
  other: 'Something else',
};

export type Reason = keyof typeof REASONS;

export const isReason = (reason: unknown): reason is Reason =>
  typeof reason === 'string' && Object.hasOwn(REASONS, reason);

export const MAX_NOTE_LENGTH = 500;
