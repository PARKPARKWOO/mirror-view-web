class WebSocketService {
  private ws: WebSocket | null = null;
  private reconnectAttempts = 0;
  private maxReconnectAttempts = 5;
  private reconnectInterval = 3000; // 3초
  private onErrorCallback: ((error: string) => void) | null = null;

  connect() {
    try {
      this.ws = new WebSocket('wss://ws.platformholder.site/ws');
      
      this.ws.onopen = () => {
        console.log('WebSocket 연결 성공');
        this.reconnectAttempts = 0;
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
        if (event.code !== 1000) { // 정상 종료가 아닌 경우
          this.notifyError(`WebSocket 연결이 종료되었습니다. (코드: ${event.code})`);
        }
        this.handleReconnect();
      };

      this.ws.onerror = (error) => {
        console.error('WebSocket 오류:', error);
        this.notifyError('WebSocket 연결 중 오류가 발생했습니다.');
      };

    } catch (error) {
      console.error('WebSocket 연결 실패:', error);
      this.handleReconnect();
    }
  }

  private handleReconnect() {
    if (this.reconnectAttempts < this.maxReconnectAttempts) {
      this.reconnectAttempts++;
      console.log(`WebSocket 재연결 시도 ${this.reconnectAttempts}/${this.maxReconnectAttempts}`);
      
      setTimeout(() => {
        this.connect();
      }, this.reconnectInterval);
    } else {
      console.error('WebSocket 최대 재연결 시도 횟수 초과');
      this.notifyError('서버와의 연결이 불안정합니다. 잠시 후 다시 시도해주세요.');
    }
  }

  disconnect() {
    if (this.ws) {
      this.ws.close();
      this.ws = null;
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