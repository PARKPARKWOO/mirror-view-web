import React from 'react';
import { useNavigate } from 'react-router-dom';

interface UploadNotificationProps {
  isVisible: boolean;
  onClose: () => void;
}

const UploadNotification: React.FC<UploadNotificationProps> = ({ isVisible, onClose }) => {
  const navigate = useNavigate();

  const handleUploadClick = () => {
    navigate('/mypage');
    onClose();
  };

  if (!isVisible) return null;

  return (
    <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50">
      <div className="bg-white rounded-lg p-8 max-w-md w-full mx-4">
        <div className="text-center">
          <div className="w-16 h-16 bg-blue-100 rounded-full flex items-center justify-center mx-auto mb-4">
            <svg 
              xmlns="http://www.w3.org/2000/svg" 
              className="h-8 w-8 text-blue-600" 
              fill="none" 
              viewBox="0 0 24 24" 
              stroke="currentColor"
            >
              <path 
                strokeLinecap="round" 
                strokeLinejoin="round" 
                strokeWidth={2} 
                d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" 
              />
            </svg>
          </div>
          <h3 className="text-xl font-bold text-gray-900 mb-4">환영합니다! 🎉</h3>
          <p className="text-gray-600 mb-6">
            이력서와 포트폴리오를 업로드하시면 더 좋은 면접 경험을 가질 수 있어요
          </p>
          <div className="flex space-x-4">
            <button
              onClick={onClose}
              className="flex-1 px-4 py-2 bg-gray-300 text-gray-700 rounded-lg hover:bg-gray-400 transition-colors"
            >
              나중에
            </button>
            <button
              onClick={handleUploadClick}
              className="flex-1 px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition-colors"
            >
              이력서/포트폴리오 등록하기
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export default UploadNotification; 