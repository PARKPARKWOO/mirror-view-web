import React, { useState, useEffect } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { getChatHistory, type ChatMessage } from '../services/chatService';

const ChatHistory: React.FC = () => {
  const { roomId } = useParams<{ roomId: string }>();
  const navigate = useNavigate();
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (roomId) {
      loadChatHistory(roomId);
    }
  }, [roomId]);

  const loadChatHistory = async (roomId: string) => {
    setIsLoading(true);
    setError(null);
    try {
      const chatMessages = await getChatHistory(roomId);
      setMessages(chatMessages);
    } catch (error) {
      console.error('채팅 기록 로드 실패:', error);
      setError('채팅 기록을 불러오는데 실패했습니다.');
    } finally {
      setIsLoading(false);
    }
  };

  const formatTimestamp = (timestamp?: string) => {
    if (!timestamp) return '';
    return new Date(timestamp).toLocaleString('ko-KR');
  };

  const getMessageTypeLabel = (messageType: string) => {
    switch (messageType) {
      case 'USER':
        return '사용자';
      case 'AI':
        return 'AI 면접관';
      default:
        return messageType;
    }
  };

  // 메시지가 로드되면 스크롤을 맨 아래로 이동
  useEffect(() => {
    if (messages.length > 0) {
      const chatContainer = document.getElementById('chat-messages');
      if (chatContainer) {
        chatContainer.scrollTop = chatContainer.scrollHeight;
      }
    }
  }, [messages]);

  if (isLoading) {
    return (
      <div className="min-h-screen bg-gray-50 flex items-center justify-center">
        <div className="text-center">
          <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-blue-500 mx-auto mb-4"></div>
          <p className="text-gray-600">채팅 기록을 불러오는 중...</p>
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="min-h-screen bg-gray-50 flex items-center justify-center">
        <div className="text-center">
          <div className="text-red-500 mb-4">
            <svg className="w-16 h-16 mx-auto" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-2.5L13.732 4c-.77-.833-1.964-.833-2.732 0L3.732 16.5c-.77.833.192 2.5 1.732 2.5z" />
            </svg>
          </div>
          <h3 className="text-lg font-medium text-gray-900 mb-2">오류가 발생했습니다</h3>
          <p className="text-gray-500 mb-4">{error}</p>
          <button
            onClick={() => navigate('/mypage')}
            className="px-4 py-2 bg-blue-500 text-white rounded hover:bg-blue-600 transition-colors"
          >
            마이페이지로 돌아가기
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gray-50">
      <div className="max-w-4xl mx-auto px-4 py-8">
        {/* 헤더 */}
        <div className="flex items-center justify-between mb-6">
          <div>
            <h1 className="text-3xl font-bold text-gray-900">채팅 기록</h1>
            <p className="text-gray-500 mt-1">채팅방 #{roomId}</p>
          </div>
          <button
            onClick={() => navigate('/mypage')}
            className="px-4 py-2 bg-gray-600 text-white rounded-lg hover:bg-gray-700 transition-colors"
          >
            마이페이지로 돌아가기
          </button>
        </div>

        {/* 채팅 기록 */}
        <div className="bg-white rounded-lg shadow-md">
          {messages.length > 0 ? (
            <div className="p-6 space-y-4 max-h-[600px] overflow-y-auto scrollbar-thin scrollbar-thumb-gray-300 scrollbar-track-gray-100" id="chat-messages">
              {messages.map((message, index) => (
                <div key={index} className={`flex ${message.messageType === 'USER' ? 'justify-end' : 'justify-start'}`}>
                  <div className={`max-w-[70%] ${message.messageType === 'USER' ? 'order-2' : 'order-1'}`}>
                    <div className={`rounded-lg p-4 ${message.messageType === 'USER' ? 'bg-blue-500 text-white' : 'bg-gray-100 text-gray-900'}`}>
                      <div className="flex items-center justify-between mb-2">
                        <span className="text-sm font-medium">
                          {getMessageTypeLabel(message.messageType)}
                        </span>
                        <span className="text-xs opacity-75">
                          {message.sender}
                        </span>
                      </div>
                      <p className="whitespace-pre-wrap">{message.content}</p>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="p-12 text-center">
              <svg className="w-16 h-16 text-gray-300 mx-auto mb-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 12h.01M12 12h.01M16 12h.01M21 12c0 4.418-4.03 8-9 8a9.863 9.863 0 01-4.255-.949L3 20l1.395-3.72C3.512 15.042 3 13.574 3 12c0-4.418 4.03-8 9-8s9 3.582 9 8z" />
              </svg>
              <h3 className="text-lg font-medium text-gray-900 mb-2">채팅 기록이 없습니다</h3>
              <p className="text-gray-500">이 채팅방에는 아직 메시지가 없습니다.</p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default ChatHistory; 