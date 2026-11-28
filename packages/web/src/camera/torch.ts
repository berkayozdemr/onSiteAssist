/**
 * The phone torch through the browser camera API. This works in Chrome on Android. Safari on iPhone does not
 * offer it, so the caller shows a "find more light" hint there instead.
 */

type TorchCapabilities = MediaTrackCapabilities & { torch?: boolean };
type TorchConstraints = MediaTrackConstraintSet & { torch?: boolean };

export function torchSupported(track: MediaStreamTrack | null | undefined): boolean {
  if (!track || typeof track.getCapabilities !== "function") return false;
  try {
    return (track.getCapabilities() as TorchCapabilities).torch === true;
  } catch {
    return false;
  }
}

/** Switches the torch. Resolves to the state the torch is in afterwards. */
export async function setTorch(track: MediaStreamTrack, on: boolean): Promise<boolean> {
  try {
    await track.applyConstraints({ advanced: [{ torch: on } as TorchConstraints] });
    return on;
  } catch {
    return false;
  }
}
