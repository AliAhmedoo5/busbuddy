import { getApps, initializeApp } from 'firebase/app';
import {
  collection,
  doc,
  getFirestore,
  onSnapshot,
  setDoc,
  writeBatch,
  type Firestore,
} from 'firebase/firestore';
import type { ControlState, TelemetryPacket } from '../domain/types';
import type { FirebaseWebConfig } from './firebaseConfig';

export type FirestoreBusRecord = TelemetryPacket & { resetEpoch?: number };

export interface RoomFirestoreTransport {
  subscribeBuses(
    roomId: string,
    onBuses: (buses: FirestoreBusRecord[]) => void,
    onError: (err: unknown) => void
  ): () => void;
  subscribeControl(
    roomId: string,
    onControl: (control: ControlState) => void,
    onError: (err: unknown) => void
  ): () => void;
  writeBus(roomId: string, record: FirestoreBusRecord): Promise<void>;
  writeControl(roomId: string, control: ControlState): Promise<void>;
  resetRoom(
    roomId: string,
    control: ControlState,
    initialBuses: FirestoreBusRecord[],
    busIdsToDelete: string[]
  ): Promise<void>;
}

function getOrInitFirestore(config: FirebaseWebConfig): Firestore {
  const existing = getApps();
  const app = existing.length > 0 ? existing[0] : initializeApp(config);
  return getFirestore(app);
}

export function createFirebaseRoomTransport(
  config: FirebaseWebConfig
): RoomFirestoreTransport {
  const db = getOrInitFirestore(config);

  return {
    subscribeBuses(roomId, onBuses, onError) {
      const colRef = collection(db, 'rooms', roomId, 'buses');
      return onSnapshot(colRef, {
        next: (snapshot) => {
          const rows: FirestoreBusRecord[] = [];
          snapshot.forEach((snapDoc) => {
            const data = snapDoc.data() as FirestoreBusRecord | undefined;
            if (data && typeof data.busId === 'string') {
              rows.push(data);
            }
          });
          onBuses(rows);
        },
        error: onError,
      });
    },

    subscribeControl(roomId, onControl, onError) {
      const controlRef = doc(db, 'rooms', roomId, 'control', 'state');
      return onSnapshot(controlRef, {
        next: (snapshot) => {
          if (!snapshot.exists()) return;
          const data = snapshot.data() as Partial<ControlState> | undefined;
          if (!data) return;
          const resetEpoch =
            typeof data.resetEpoch === 'number' && data.resetEpoch >= 0
              ? Math.floor(data.resetEpoch)
              : 0;
          const reliefBuses = Array.isArray(data.reliefBuses)
            ? data.reliefBuses.filter((id): id is string => typeof id === 'string')
            : [];
          onControl({ resetEpoch, reliefBuses });
        },
        error: onError,
      });
    },

    async writeBus(roomId, record) {
      const busRef = doc(db, 'rooms', roomId, 'buses', record.busId);
      await setDoc(busRef, record, { merge: false });
    },

    async writeControl(roomId, control) {
      const controlRef = doc(db, 'rooms', roomId, 'control', 'state');
      await setDoc(
        controlRef,
        {
          resetEpoch: control.resetEpoch,
          reliefBuses: [...control.reliefBuses],
        },
        { merge: false }
      );
    },

    async resetRoom(roomId, control, initialBuses, busIdsToDelete) {
      const batch = writeBatch(db);
      for (const id of busIdsToDelete) {
        batch.delete(doc(db, 'rooms', roomId, 'buses', id));
      }
      batch.set(
        doc(db, 'rooms', roomId, 'control', 'state'),
        {
          resetEpoch: control.resetEpoch,
          reliefBuses: [...control.reliefBuses],
        },
        { merge: false }
      );
      for (const record of initialBuses) {
        batch.set(doc(db, 'rooms', roomId, 'buses', record.busId), record, {
          merge: false,
        });
      }
      await batch.commit();
    },
  };
}
