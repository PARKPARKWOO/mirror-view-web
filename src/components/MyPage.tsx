import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import axiosInstance from '../axiosInstance';
import { getChatRooms, type ChatRoom } from '../services/chatService';

const MyPage: React.FC = () => {
  const navigate = useNavigate();
  const { user, logout } = useAuth();
  const [resumes, setResumes] = useState<any[]>([]);
  const [portfolio, setPortfolio] = useState<any[]>([]);
  const [chatRooms, setChatRooms] = useState<ChatRoom[]>([]);
  const [isUploading, setIsUploading] = useState(false);
  const [isLoadingChatRooms, setIsLoadingChatRooms] = useState(false);

  useEffect(() => {
    if (user) {
      setResumes(user.resumes || []);
      setPortfolio(user.portfolio || []);
      loadChatRooms();
    }
  }, [user]);

  const loadChatRooms = async () => {
    setIsLoadingChatRooms(true);
    try {
      const rooms = await getChatRooms();
      setChatRooms(rooms);
    } catch (error) {
      console.error('채팅방 목록 로드 실패:', error);
    } finally {
      setIsLoadingChatRooms(false);
    }
  };

  const handleFileUpload = async (file: File, type: 'resume' | 'portfolio') => {
    if (!file) return;

    setIsUploading(true);
    const formData = new FormData();
    formData.append('file', file);

    try {
      const endpoint = type === 'resume' ? '/api/v1/users/resume' : '/api/v1/users/portfolio';
      const response = await axiosInstance.post(endpoint, formData, {
        headers: {
          'Content-Type': 'multipart/form-data',
        },
      });

      if (response.data.success) {
        // 파일 업로드 성공 후 사용자 정보 새로고침
        window.location.reload();
      }
    } catch (error) {
      console.error('파일 업로드 실패:', error);
      alert('파일 업로드에 실패했습니다.');
    } finally {
      setIsUploading(false);
    }
  };

  const handleFileDelete = async (fileId: number, type: 'resume' | 'portfolio') => {
    try {
      const endpoint = type === 'resume' ? '/api/v1/users/resume' : '/api/v1/users/portfolio';
      const response = await axiosInstance.delete(`${endpoint}/${fileId}`);

      if (response.data.success) {
        // 파일 삭제 성공 후 사용자 정보 새로고침
        window.location.reload();
      }
    } catch (error) {
      console.error('파일 삭제 실패:', error);
      alert('파일 삭제에 실패했습니다.');
    }
  };

  const handleLogout = () => {
    logout();
    navigate('/');
  };

  return (
    <div className="min-h-screen bg-gray-50">
      <div className="max-w-4xl mx-auto px-4 py-8">
        {/* 헤더 */}
        <div className="flex justify-between items-center mb-8">
          <h1 className="text-3xl font-bold text-gray-900">마이페이지</h1>
          <div className="flex items-center space-x-4">
            <button
              onClick={() => navigate('/')}
              className="px-4 py-2 bg-gray-600 text-white rounded-lg hover:bg-gray-700 transition-colors"
            >
              홈으로
            </button>
            <button
              onClick={handleLogout}
              className="px-4 py-2 bg-red-500 text-white rounded-lg hover:bg-red-600 transition-colors"
            >
              로그아웃
            </button>
          </div>
        </div>

        {/* 이력서 섹션 */}
        <div className="bg-white rounded-lg shadow-md p-6 mb-6">
          <h2 className="text-2xl font-semibold mb-4">이력서</h2>
          <div className="space-y-4">
            {resumes.length > 0 ? (
              resumes.map((resume) => (
                <div key={resume.id} className="flex items-center justify-between p-4 bg-gray-50 rounded-lg">
                  <div className="flex items-center space-x-4">
                    <svg className="w-8 h-8 text-blue-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                    </svg>
                    <div>
                      <p className="font-medium text-gray-900">{resume.fileAlias}</p>
                      <p className="text-sm text-gray-500">업로드: {new Date(resume.uploadedAt).toLocaleDateString()}</p>
                    </div>
                  </div>
                  <button
                    onClick={() => handleFileDelete(resume.id, 'resume')}
                    className="px-3 py-1 bg-red-500 text-white rounded hover:bg-red-600 transition-colors"
                  >
                    삭제
                  </button>
                </div>
              ))
            ) : (
              <p className="text-gray-500">등록된 이력서가 없습니다.</p>
            )}
            <div className="border-2 border-dashed border-gray-300 rounded-lg p-6 text-center">
              <input
                type="file"
                id="resume-upload"
                accept=".pdf,.doc,.docx"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) handleFileUpload(file, 'resume');
                }}
                className="hidden"
                disabled={isUploading}
              />
              <label htmlFor="resume-upload" className="cursor-pointer">
                <svg className="w-12 h-12 text-gray-400 mx-auto mb-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M7 16a4 4 0 01-.88-7.903A5 5 0 1115.9 6L16 6a5 5 0 011 9.9M15 13l-3-3m0 0l-3 3m3-3v12" />
                </svg>
                <p className="text-gray-600">이력서 파일을 업로드하세요</p>
                <p className="text-sm text-gray-500 mt-2">PDF, DOC, DOCX 파일 지원</p>
              </label>
            </div>
          </div>
        </div>

        {/* 포트폴리오 섹션 */}
        <div className="bg-white rounded-lg shadow-md p-6 mb-6">
          <h2 className="text-2xl font-semibold mb-4">포트폴리오</h2>
          <div className="space-y-4">
            {portfolio.length > 0 ? (
              portfolio.map((item) => (
                <div key={item.id} className="flex items-center justify-between p-4 bg-gray-50 rounded-lg">
                  <div className="flex items-center space-x-4">
                    <svg className="w-8 h-8 text-green-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 11H5m14 0a2 2 0 012 2v6a2 2 0 01-2 2H5a2 2 0 01-2-2v-6a2 2 0 012-2m14 0V9a2 2 0 00-2-2M5 11V9a2 2 0 012-2m0 0V5a2 2 0 012-2h6a2 2 0 012 2v2M7 7h10" />
                    </svg>
                    <div>
                      <p className="font-medium text-gray-900">{item.fileAlias}</p>
                      <p className="text-sm text-gray-500">업로드: {new Date(item.uploadedAt).toLocaleDateString()}</p>
                    </div>
                  </div>
                  <button
                    onClick={() => handleFileDelete(item.id, 'portfolio')}
                    className="px-3 py-1 bg-red-500 text-white rounded hover:bg-red-600 transition-colors"
                  >
                    삭제
                  </button>
                </div>
              ))
            ) : (
              <p className="text-gray-500">등록된 포트폴리오가 없습니다.</p>
            )}
            <div className="border-2 border-dashed border-gray-300 rounded-lg p-6 text-center">
              <input
                type="file"
                id="portfolio-upload"
                accept=".pdf,.doc,.docx,.zip,.rar"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) handleFileUpload(file, 'portfolio');
                }}
                className="hidden"
                disabled={isUploading}
              />
              <label htmlFor="portfolio-upload" className="cursor-pointer">
                <svg className="w-12 h-12 text-gray-400 mx-auto mb-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M7 16a4 4 0 01-.88-7.903A5 5 0 1115.9 6L16 6a5 5 0 011 9.9M15 13l-3-3m0 0l-3 3m3-3v12" />
                </svg>
                <p className="text-gray-600">포트폴리오 파일을 업로드하세요</p>
                <p className="text-sm text-gray-500 mt-2">PDF, DOC, DOCX, ZIP, RAR 파일 지원</p>
              </label>
            </div>
          </div>
        </div>

        {/* 채팅방 기록 섹션 */}
        <div className="bg-white rounded-lg shadow-md p-6">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="text-2xl font-semibold">채팅방 기록</h2>
              <p className="text-sm text-gray-500 mt-1">참여했던 인터뷰 채팅방 목록입니다</p>
            </div>
            <button
              onClick={loadChatRooms}
              disabled={isLoadingChatRooms}
              className="px-3 py-1 bg-blue-500 text-white rounded hover:bg-blue-600 transition-colors disabled:opacity-50"
            >
              {isLoadingChatRooms ? '새로고침 중...' : '새로고침'}
            </button>
          </div>
          <div className="space-y-4">
            {isLoadingChatRooms ? (
              <div className="flex items-center justify-center py-8">
                <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-blue-500"></div>
                <span className="ml-3 text-gray-600">채팅방 목록을 불러오는 중...</span>
              </div>
            ) : chatRooms.length > 0 ? (
              chatRooms.map((room) => (
                <div key={room.id} className="flex items-center justify-between p-4 bg-gray-50 rounded-lg hover:bg-gray-100 transition-colors border border-gray-200">
                  <div className="flex items-center space-x-4">
                    <div className="flex-shrink-0">
                      <svg className="w-8 h-8 text-purple-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 12h.01M12 12h.01M16 12h.01M21 12c0 4.418-4.03 8-9 8a9.863 9.863 0 01-4.255-.949L3 20l1.395-3.72C3.512 15.042 3 13.574 3 12c0-4.418 4.03-8 9-8s9 3.582 9 8z" />
                      </svg>
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="font-medium text-gray-900 truncate">채팅방 #{room.id}</p>
                      <p className="text-sm text-gray-500">생성자: {room.createdBy}</p>
                      <p className="text-xs text-gray-400">방 ID: {room.id}</p>
                    </div>
                  </div>
                  <div className="flex items-center space-x-2">
                    <button
                      onClick={() => navigate(`/chat-history/${room.id}`)}
                      className="px-4 py-2 bg-purple-500 text-white rounded hover:bg-purple-600 transition-colors text-sm font-medium"
                    >
                      기록 보기
                    </button>
                  </div>
                </div>
              ))
            ) : (
              <div className="text-center py-12">
                <svg className="w-20 h-20 text-gray-300 mx-auto mb-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 12h.01M12 12h.01M16 12h.01M21 12c0 4.418-4.03 8-9 8a9.863 9.863 0 01-4.255-.949L3 20l1.395-3.72C3.512 15.042 3 13.574 3 12c0-4.418 4.03-8 9-8s9 3.582 9 8z" />
                </svg>
                <h3 className="text-lg font-medium text-gray-900 mb-2">채팅방 기록이 없습니다</h3>
                <p className="text-gray-500 mb-4">아직 참여한 인터뷰가 없습니다.</p>
                <button
                  onClick={() => navigate('/interview')}
                  className="px-4 py-2 bg-purple-500 text-white rounded hover:bg-purple-600 transition-colors"
                >
                  새로운 인터뷰 시작하기
                </button>
              </div>
            )}
          </div>
        </div>

        {/* 로딩 상태 */}
        {isUploading && (
          <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50">
            <div className="bg-white p-6 rounded-lg">
              <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-blue-500 mx-auto mb-4"></div>
              <p className="text-gray-600">파일을 업로드하고 있습니다...</p>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export default MyPage; 