import { apiRestoreSession, setApiSession } from "./api";
import { getDeviceId } from "./deviceId";
import { getRefreshToken, setRefreshToken, setSessionToken } from "./sessionToken";

let inflight: Promise<boolean> | null = null;

/** After an offline sign-in (no server session), swap this device's refresh
 *  credential for a fresh session once the internet is back. Never sends
 *  the PIN. Returns true when a new session is active. Single-flight. */
export function tryRestoreSession(userId: string | null | undefined): Promise<boolean> {
  if (!userId) return Promise.resolve(false);
  if (inflight) return inflight;
  inflight = (async () => {
    try {
      const refresh = await getRefreshToken();
      if (!refresh) return false;
      const r = await apiRestoreSession(refresh, await getDeviceId(), userId);
      // Credential belongs to another account (shared device) → don't use it.
      if (r.userId !== userId) return false;
      await setRefreshToken(r.deviceRefreshToken);
      await setSessionToken(r.sessionToken);
      setApiSession(r.sessionToken);
      return true;
    } catch (e: any) {
      // Server rejected the credential → forget it (network errors keep it).
      // 403 = it belongs to another account on this shared device → keep.
      if (e?.status === 401) await setRefreshToken(null);
      return false;
    } finally {
      inflight = null;
    }
  })();
  return inflight;
}
