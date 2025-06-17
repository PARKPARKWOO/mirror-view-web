import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import SocialLoginButton from './SocialLoginButton';
import LoginModal from './LoginModal';

const Home: React.FC = () => {
  const navigate = useNavigate();
  const [isLoginModalOpen, setIsLoginModalOpen] = useState(false);

  const handleFreeInterview = () => {
    navigate('/interview');
  };

  const handleLogin = () => {
    setIsLoginModalOpen(true);
  };

  const handleKakaoLogin = () => {
    const kakaoLoginUrl = process.env.NODE_ENV === 'development' 
      ? 'https://auth.platformholder.site/oauth2/authorization/4'
      : 'https://auth.platformholder.site/oauth2/authorization/4';
    window.location.href = kakaoLoginUrl;
  };

  const handleNaverLogin = () => {
    const naverLoginUrl = process.env.NODE_ENV === 'development' 
      ? 'https://auth.platformholder.site/oauth2/authorization/7'
      : 'https://auth.platformholder.site/oauth2/authorization/7';
    window.location.href = naverLoginUrl;
  };

  return (
    <div className="min-h-screen bg-gray-900 text-white">
      <div className="container mx-auto px-4 py-8">
        <div className="flex justify-between items-center mb-8">
          <h1 className="text-2xl font-bold">AI 면접 연습</h1>
          <nav className="flex items-center gap-4">
            <ul className="flex gap-4">
              <li><a href="#" className="hover:text-blue-400">홈</a></li>
              <li><a href="#" className="hover:text-blue-400">서비스</a></li>
              <li><a href="#" className="hover:text-blue-400">가격</a></li>
              <li><a href="#" className="hover:text-blue-400">블로그</a></li>
            </ul>
            <button
              onClick={handleLogin}
              className="ml-4 bg-blue-500 px-4 py-2 rounded-lg text-sm font-semibold hover:bg-blue-600 transition-colors"
            >
              로그인
            </button>
          </nav>
        </div>

        <LoginModal 
          isOpen={isLoginModalOpen} 
          onClose={() => setIsLoginModalOpen(false)} 
        />

        <div className="text-center py-20">
          <h2 className="text-5xl font-bold mb-4">AI 면접으로 실전 연습하세요</h2>
          <p className="text-xl text-gray-400 mb-8">
            실제 면접과 같은 환경에서 AI 면접관과 함께 연습하세요
          </p>
          <button
            onClick={handleFreeInterview}
            className="bg-blue-500 px-8 py-3 rounded-lg text-lg font-semibold hover:bg-blue-600 transition-colors"
          >
            무료 면접보기
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-8 mt-20">
          <div className="bg-gray-800 p-6 rounded-lg">
            <h3 className="text-xl font-bold mb-4">실시간 피드백</h3>
            <p className="text-gray-400">
              AI가 제공하는 실시간 피드백으로 면접 실력을 향상시키세요
            </p>
          </div>
          <div className="bg-gray-800 p-6 rounded-lg">
            <h3 className="text-xl font-bold mb-4">다양한 질문</h3>
            <p className="text-gray-400">
              직무별, 난이도별 맞춤형 면접 질문으로 준비하세요
            </p>
          </div>
          <div className="bg-gray-800 p-6 rounded-lg">
            <h3 className="text-xl font-bold mb-4">면접 분석</h3>
            <p className="text-gray-400">
              면접 후 상세한 분석 리포트로 개선점을 파악하세요
            </p>
          </div>
        </div>
      </div>
    </div>
  );
};

export default Home; 