import {Injectable, signal} from '@angular/core';
import { UserGeneralData} from "../../interfaces/userConfig";

/** A Call both participants were told to join; `roomName` is made by the server. */
export interface ActiveCallData {
  roomName: string;
  callerId: number;
  calleeId: number;
}

@Injectable({
  providedIn: 'root'
})
export class LiveChatService {
  private _selectedChatId = signal<UserGeneralData>({} as UserGeneralData);
  public readonly selectedChatId = this._selectedChatId.asReadonly();
  private _activeCallData = signal<ActiveCallData | null>(null);
  public readonly activeCallData = this._activeCallData.asReadonly();

  setSelectedChatId(selectedChatId: UserGeneralData) {
    this._selectedChatId.set(selectedChatId);
  }
  getSelectedChatId() {
    return this.selectedChatId;
  }
    setActiveCallData(data: ActiveCallData | null) {
        this._activeCallData.set(data);
    }
    getActiveCallData() {
        return this.activeCallData;
    }


}
