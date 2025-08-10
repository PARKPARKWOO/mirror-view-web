class WebSocketService {
  private ws: WebSocket | null = null;
  private reconnectAttempts = 0;
  private maxReconnectAttempts = 5;
  private reconnectInterval = 3000; // 3초
  private onErrorCallback: ((error: string) => void) | null = null;
  private isManualDisconnect = false; // 수동 연결 해제 여부
  private reconnectTimer: NodeJS.Timeout | null = null; // 재연결 타이머

  connect() {
    // 이미 연결된 상태라면 연결하지 않음
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      console.log('WebSocket이 이미 연결된 상태입니다.');
      return;
    }

    // 이미 수동 연결 해제된 상태라면 연결하지 않음
    if (this.isManualDisconnect) {
      console.log('수동 연결 해제 상태 - WebSocket 연결 시도하지 않음');
      return;
    }

    try {
      console.log('WebSocket 연결 시도...');
      this.ws = new WebSocket('wss://ws.platformholder.site/ws');
      
      this.ws.onopen = () => {
        console.log('WebSocket 연결 성공');
        this.reconnectAttempts = 0;
        this.isManualDisconnect = false; // 연결 성공 시 플래그 리셋
      };

      this.ws.onmessage = (event) => {
        try {
          const data = JSON.parse(event.data);
          console.log('WebSocket 메시지 수신:', data);
          // 여기에 메시지 처리 로직 추가
        } catch (error) {
          console.error('WebSocket 메시지 파싱 오류:', error);
        }
      };

      this.ws.onclose = (event) => {
        console.log('WebSocket 연결 종료:', event.code, event.reason);
        
        // 수동 연결 해제가 아닌 경우에만 재연결 시도
        if (!this.isManualDisconnect) {
          if (event.code !== 1000) { // 정상 종료가 아닌 경우
            this.notifyError(`WebSocket 연결이 종료되었습니다. (코드: ${event.code})`);
          }
          this.handleReconnect();
        } else {
          console.log('수동 연결 해제로 인한 종료 - 재연결 시도하지 않음');
        }
      };

      this.ws.onerror = (error) => {
        console.error('WebSocket 오류:', error);
        this.notifyError('WebSocket 연결 중 오류가 발생했습니다.');
      };

    } catch (error) {
      console.error('WebSocket 연결 실패:', error);
      if (!this.isManualDisconnect) {
        this.handleReconnect();
      }
    }
  }

  private handleReconnect() {
    if (this.reconnectAttempts < this.maxReconnectAttempts && !this.isManualDisconnect) {
      this.reconnectAttempts++;
      console.log(`WebSocket 재연결 시도 ${this.reconnectAttempts}/${this.maxReconnectAttempts}`);
      
      this.reconnectTimer = setTimeout(() => {
        if (!this.isManualDisconnect) {
          this.connect();
        }
      }, this.reconnectInterval);
    } else if (this.reconnectAttempts >= this.maxReconnectAttempts) {
      console.error('WebSocket 최대 재연결 시도 횟수 초과');
      this.notifyError('서버와의 연결이 불안정합니다. 잠시 후 다시 시도해주세요.');
    }
  }

  disconnect() {
    console.log('WebSocket 수동 연결 해제 시작');
    this.isManualDisconnect = true; // 수동 연결 해제 플래그 설정
    this.reconnectAttempts = 0; // 재연결 시도 횟수 리셋
    
    // 재연결 타이머가 있다면 취소
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    
    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }
    console.log('WebSocket 연결 해제 완료');
  }

  // 연결 상태 리셋 (새로운 컴포넌트에서 연결을 위해)
  resetConnectionState() {
    console.log('WebSocket 연결 상태 리셋');
    this.isManualDisconnect = false;
    this.reconnectAttempts = 0;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }

  send(message: any) {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(message));
    } else {
      console.error('WebSocket이 연결되지 않았습니다.');
    }
  }

  isConnected(): boolean {
    return this.ws?.readyState === WebSocket.OPEN;
  }

  isManualDisconnected(): boolean {
    return this.isManualDisconnect;
  }

  setErrorCallback(callback: (error: string) => void) {
    this.onErrorCallback = callback;
  }

  private notifyError(error: string) {
    if (this.onErrorCallback) {
      this.onErrorCallback(error);
    }
  }
}

export const websocketService = new WebSocketService(); 