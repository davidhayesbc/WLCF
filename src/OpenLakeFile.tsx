import { useEffect, useRef, useState } from 'react';
import { requireOptionalNativeModule } from 'expo';
import { AppState, Keyboard, Modal, Platform } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { StationPackSettings, type OpenedLakeFile } from './StationPackSettings';
import { MAX_STATION_PACK_BYTES } from './station-pack';

type LakeFileModule = {
  addListener(event: 'lakeFileAvailable', listener: () => void): { remove(): void };
  takeOpenedFile(limit: number): Promise<OpenedLakeFile | null>;
};

const native = Platform.OS === 'android' ? requireOptionalNativeModule<LakeFileModule>('WLCFLakeFile') : null;

type Props = Omit<React.ComponentProps<typeof StationPackSettings>, 'openedFile' | 'onBack' | 'saveLock'>;

export function OpenLakeFile(props: Props) {
  const saveLock = useRef(false);
  const [file, setFile] = useState<OpenedLakeFile | null>(null);
  useEffect(() => {
    if (!native || file) return;
    let active = true;
    let running = false;
    let pending = false;
    const drain = async () => {
      pending = true;
      if (running) return;
      running = true;
      try {
        while (active && pending) {
          pending = false;
          const result = await native.takeOpenedFile(MAX_STATION_PACK_BYTES);
          if (result && active) {
            Keyboard.dismiss();
            setFile(result);
            break;
          }
        }
      } catch {
        if (active) setFile({status:'unreadable'});
      } finally {
        running = false;
      }
    };
    const listener = native.addListener('lakeFileAvailable', () => { void drain(); });
    const appState = AppState.addEventListener('change', state => {
      if (state === 'active') void drain();
    });
    void drain();
    return () => {
      active = false;
      listener.remove();
      appState.remove();
    };
  }, [file]);

  if (!file) return null;
  const close = () => { if (!saveLock.current) setFile(null); };
  return <Modal visible animationType="slide" onRequestClose={close}>
    <SafeAreaView style={{flex:1, backgroundColor:'#f4f8fa'}}>
      <StationPackSettings {...props} openedFile={file} saveLock={saveLock} onBack={close} />
    </SafeAreaView>
  </Modal>;
}
