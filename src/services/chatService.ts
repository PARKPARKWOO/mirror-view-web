import axiosInstance from '../axiosInstance';

export interface ChatRoom {
  createdBy: string;
  id: string;
}

export interface ChatRoomResponse {
  success: boolean;
  data: ChatRoom[];
  message?: string;
}

export interface ChatMessageKey {
  // ChatMessageKey 구조는 서버에서 정의된 대로 사용
}

export interface ChatMessage {
  id: ChatMessageKey;
  sender: string;
  content: string;
  messageType: 'USER' | 'AI';
}

export interface PaginatedApiResponseDto<T> {
  contents: T[];
  hasNextPage: boolean;
  totalCount: number;
}

export interface PaginatedApiResponseBody<T> {
  success: boolean;
  data: PaginatedApiResponseDto<T>;
  message?: string;
}

export const getChatRooms = async (): Promise<ChatRoom[]> => {
  try {
    const response = await axiosInstance.get<ChatRoomResponse>('/api/v1/chat/room');
    return response.data.data || [];
  } catch (error) {
    console.error('채팅방 목록 조회 실패:', error);
    throw error;
  }
};

export const getChatHistory = async (chatRoomId: string): Promise<ChatMessage[]> => {
  try {
    const response = await axiosInstance.get<PaginatedApiResponseBody<ChatMessage>>(`/api/v1/chat/room/${chatRoomId}`);
    return response.data.data.contents || [];
  } catch (error) {
    console.error('채팅방 히스토리 조회 실패:', error);
    throw error;
  }
}; 