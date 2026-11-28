import { GoogleSignin, isErrorWithCode, statusCodes } from '@react-native-google-signin/google-signin';
import { Platform } from 'react-native';
import { selectPreviewAccount, type SignInOutcome } from './google-account-model';

const webClientId = process.env.EXPO_PUBLIC_WLCF_GOOGLE_WEB_CLIENT_ID;
const iosClientId = process.env.EXPO_PUBLIC_WLCF_GOOGLE_IOS_CLIENT_ID;
export const googleSignInEnabled = Boolean(webClientId &&
  (Platform.OS === 'android' || (Platform.OS === 'ios' && iosClientId)));

let configured = false;

export async function signInGoogle(): Promise<SignInOutcome> {
  if (!googleSignInEnabled) return { state: 'unconfigured' };
  try {
    if (!configured) {
      GoogleSignin.configure({ webClientId, iosClientId, offlineAccess: false, scopes: [] });
      configured = true;
    }
    if (Platform.OS === 'android' &&
        !(await GoogleSignin.hasPlayServices({ showPlayServicesUpdateDialog: false }))) {
      return { state: 'unavailable' };
    }
    // No Drive/Sheets scope, no server auth code, no upload. Do not log the native response.
    const outcome = selectPreviewAccount(await GoogleSignin.signIn());
    if (outcome.state === 'failed') await GoogleSignin.signOut().catch(() => {});
    return outcome;
  } catch (error) {
    if (isErrorWithCode(error) && error.code === statusCodes.PLAY_SERVICES_NOT_AVAILABLE) {
      return { state: 'unavailable' };
    }
    return { state: 'failed' };
  }
}

export async function signOutGoogle(): Promise<boolean> {
  if (!configured) return true;
  try {
    await GoogleSignin.signOut();
    return true;
  } catch {
    return false;
  }
}
