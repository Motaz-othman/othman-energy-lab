// Model per agent role: shared by the server adapter and the browser (verification fingerprints name the model, so a
// decision cached for one model is not reused for another).
export const MODELS = { architect: 'claude-sonnet-5-6', assistant: 'claude-haiku-5-5', verifier: 'claude-sonnet-5-6' } as const;
