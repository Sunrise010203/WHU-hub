export interface RefractionEnvironment {
  hostname: string;
  userAgent: string;
  backdropSupported: boolean;
}

// This is a deliberately bounded experiment, not a general support detector.
// New engines need a pixel check before expanding the approved scope.
export function selectionRefractionAllowed(environment: RefractionEnvironment) {
  return ['localhost', '127.0.0.1', '[::1]'].includes(environment.hostname)
    && /Edg\/157\./.test(environment.userAgent)
    && environment.backdropSupported;
}
