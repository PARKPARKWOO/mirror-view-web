import React from 'react';
import kakaoLogo from '../assets/kakao.png';
import naverLogo from '../assets/naver.png';

interface LoginModalProps {
  isOpen: boolean;
  onClose: () => void;
}

const LoginModal: React.FC<LoginModalProps> = ({ isOpen, onClose }) => {
  if (!isOpen) return null;

  const kakaoLoginUrl = process.env.NODE_ENV === 'development' 
    ? 'https://auth.platformholder.site/oauth2/authorization/4'
    : 'https://auth.platformholder.site/oauth2/authorization/4';

  const naverLoginUrl = process.env.NODE_ENV === 'development' 
    ? 'https://auth.platformholder.site/oauth2/authorization/7'
    : 'https://auth.platformholder.site/oauth2/authorization/7';

  return (
    <div className="fixed inset-0 bg-black bg-opacity-50 z-50 flex items-center justify-center">
      <div className="bg-white rounded-lg p-8 max-w-sm w-full mx-4 relative">
        <button 
          onClick={onClose}
          className="absolute top-4 right-4 text-gray-500 hover:text-gray-700"
        >
          <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M6 18L18 6M6 6l12 12" />
          </svg>
        </button>

        <h2 className="text-2xl font-bold text-center mb-6">로그인</h2>
        <div className="space-y-4">
          <a 
            href={kakaoLoginUrl}
            className="flex items-center justify-center w-full bg-yellow-300 hover:bg-yellow-400 
              text-black py-3 rounded-lg transition-colors duration-200"
          >
            <img src={kakaoLogo} alt="카카오 로그인" className="h-5 w-auto mr-2" />
            카카오로 시작하기
          </a>
          
          <a 
            href={naverLoginUrl}
            className="flex items-center justify-center w-full bg-[#03C75A] hover:bg-[#02b351] 
              text-white py-3 rounded-lg transition-colors duration-200"
          >
            <img src={naverLogo} alt="네이버 로그인" className="h-5 w-auto mr-2" />
            네이버로 시작하기
          </a>
        </div>
      </div>
    </div>
  );
};

export default LoginModal; 