import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import LoginModal from './LoginModal';
import UploadNotification from './UploadNotification';

interface HomeProps {
  user: any;
}

const Home: React.FC<HomeProps> = ({ user }) => {
  const navigate = useNavigate();
  const [isLoginModalOpen, setIsLoginModalOpen] = useState(false);
  const [showUploadNotification, setShowUploadNotification] = useState(false);

  // 최초 로그인 시 알림 표시
  useEffect(() => {
    console.log('Home - User data:', user);
    if (user && (user.resumes?.length === 0 || user.portfolio?.length === 0)) {
      console.log('Home - Showing upload notification');
      const hasShownNotification = localStorage.getItem('uploadNotificationShown');
      if (!hasShownNotification) {
        setShowUploadNotification(true);
        localStorage.setItem('uploadNotificationShown', 'true');
      }
    }
  }, [user]);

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

  // 테스트용: 알림 강제 표시
  const forceShowNotification = () => {
    localStorage.removeItem('uploadNotificationShown');
    setShowUploadNotification(true);
  };

  return (
    <div className="min-h-screen overflow-x-hidden bg-gradient-to-b from-blue-50 to-white">
      {/* 첫 번째 섹션 - Hero 섹션 */}
      <section className="relative w-full min-h-screen bg-gradient-to-b from-blue-600 to-blue-400">
        <div className="max-w-7xl mx-auto px-4 py-16">
          {/* 헤더 */}
          <header className="flex justify-between items-center mb-16">
            <div className="flex items-center">
              <div className="w-16 h-16 bg-white/20 backdrop-blur-sm rounded-full" />
              <h1 className="ml-4 text-white text-3xl font-bold tracking-wider">MIRROR VIEW</h1>
            </div>
            <nav className="hidden md:flex items-center space-x-8">
              <a href="#" className="text-white/90 text-xl hover:text-white transition-colors">Home</a>
              <a href="#" className="text-white/90 text-xl hover:text-white transition-colors">면접 목록</a>
              <a href="#" className="text-white/90 text-xl hover:text-white transition-colors">마이페이지</a>
              <a href="#" className="text-white/90 text-xl hover:text-white transition-colors">About us</a>
            </nav>
                          <div className="flex items-center space-x-4">
                {!user ? (
                  <>
                    <button onClick={handleLogin} className="px-6 py-2 bg-white/20 backdrop-blur-sm text-white rounded-full hover:bg-white/30 transition-colors">
                      Login
                    </button>
                    <button className="px-6 py-2 bg-white text-blue-600 rounded-full hover:bg-blue-50 transition-colors">
                      Sign Up
                    </button>
                  </>
                ) : (
                  <div className="flex items-center space-x-4">
                    <button 
                      onClick={() => navigate('/mypage')}
                      className="px-6 py-2 bg-white/20 backdrop-blur-sm text-white rounded-full hover:bg-white/30 transition-colors"
                    >
                      마이페이지
                    </button>
                    <button 
                      onClick={forceShowNotification}
                      className="px-6 py-2 bg-yellow-500 text-white rounded-full hover:bg-yellow-600 transition-colors"
                    >
                      테스트 알림
                    </button>
                    <div className="w-10 h-10 bg-white/20 backdrop-blur-sm rounded-full flex items-center justify-center">
                      <svg 
                        xmlns="http://www.w3.org/2000/svg" 
                        className="h-6 w-6 text-white" 
                        fill="none" 
                        viewBox="0 0 24 24" 
                        stroke="currentColor"
                      >
                        <path 
                          strokeLinecap="round" 
                          strokeLinejoin="round" 
                          strokeWidth={2} 
                          d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z" 
                        />
                      </svg>
                    </div>
                  </div>
                )}
              </div>
          </header>

          {/* 메인 콘텐츠 */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-16 items-center min-h-[calc(100vh-200px)]">
            <div>
              <h2 className="text-5xl md:text-6xl font-bold mb-8">
                <span className="text-amber-300">면접,</span>
                <span className="text-white"> AI로 끝내자.</span>
              </h2>
              <p className="text-white/90 text-2xl md:text-3xl mb-12">
                면접 준비, 막막하셨나요? AI 면접 연습으로 객관적인 실력 점검과 개선 방향을 얻으세요.
              </p>
              <div className="flex items-center space-x-8">
                <button
                  onClick={handleFreeInterview}
                  className="px-8 py-4 bg-white text-blue-600 text-2xl font-semibold rounded-full hover:bg-blue-50 transition-colors"
                >
                  무료 면접 보기
                </button>
                <button className="flex items-center space-x-2 text-white/90 text-2xl hover:text-white transition-colors">
                  <span>Watch how it works</span>
                  <div className="w-10 h-10 bg-white/20 backdrop-blur-sm rounded-full" />
                </button>
              </div>
            </div>

            {/* 통계 카드 */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
              <div className="bg-white/20 backdrop-blur-sm rounded-[20px] p-6">
                <div className="text-white text-2xl font-bold">250k</div>
                <div className="text-white/90 text-xl">Assisted Student</div>
              </div>
              {/* 추가 통계 카드들 */}
            </div>
          </div>
        </div>
      </section>

      {/* 두 번째 섹션 - 특징 소개 */}
      <section className="relative w-full min-h-[758px] px-4 py-16">
        <div className="max-w-7xl mx-auto">
          <div className="text-center mb-16">
            <h2 className="text-4xl md:text-5xl font-bold mb-8">
              <span className="text-blue-600">왜</span>
              <span className="text-blue-800"> </span>
              <span className="text-amber-500">Mirror view</span>
              <span className="text-blue-600">를 선택해야 할까요?</span>
            </h2>
            <p className="text-gray-600 text-xl md:text-2xl max-w-3xl mx-auto">
              주관적인 판단이 아닌 AI의 데이터 기반 분석으로 <br/>당신의 현재 면접 실력을 정확하게 파악할 수 있습니다.
            </p>
          </div>

          {/* 카드 그리드 */}
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-8">
            {/* 카드 1 */}
            <div className="bg-white rounded-[20px] shadow-lg p-8 relative hover:shadow-xl transition-shadow">
              <div className="w-24 h-24 bg-blue-500 rounded-full shadow-lg absolute -top-12 left-1/2 transform -translate-x-1/2" />
              <div className="mt-16 text-center">
                <h3 className="text-blue-800 text-2xl font-medium mb-4">
                  실제와 같은 <br/>AI 면접 시뮬레이션
                </h3>
                <p className="text-gray-600 text-lg">
                  실제 면접 환경을 그대로 구현. AI 면접관과의 상호작용을 통해 실전 감각을 익히세요.
                </p>
              </div>
            </div>

            {/* 카드 2 */}
            <div className="bg-white rounded-[20px] shadow-lg p-8 relative hover:shadow-xl transition-shadow">
              <div className="w-24 h-24 bg-blue-500 rounded-full shadow-lg absolute -top-12 left-1/2 transform -translate-x-1/2" />
              <div className="mt-16 text-center">
                <h3 className="text-blue-800 text-2xl font-medium mb-4">
                  AI 기반의 <br/>정밀한 피드백
                </h3>
                <p className="text-gray-600 text-lg">
                  답변 내용의 논리성, 핵심 키워드 활용은 물론, 목소리 톤, 속도, 시선 처리, 자세까지 AI가 꼼꼼하게 분석합니다.
                </p>
              </div>
            </div>

            {/* 카드 3 */}
            <div className="bg-white rounded-[20px] shadow-lg p-8 relative hover:shadow-xl transition-shadow">
              <div className="w-24 h-24 bg-blue-500 rounded-full shadow-lg absolute -top-12 left-1/2 transform -translate-x-1/2" />
              <div className="mt-16 text-center">
                <h3 className="text-blue-800 text-2xl font-medium mb-4">
                  맞춤형 질문 <br/>& 시나리오
                </h3>
                <p className="text-gray-600 text-lg">
                  지원하는 직무, 산업, 회사에 맞춰 AI가 최적의 질문을 생성하고 다양한 면접 상황을 경험할 수 있습니다.
                </p>
              </div>
            </div>

            {/* 카드 4 */}
            <div className="bg-white rounded-[20px] shadow-lg p-8 relative hover:shadow-xl transition-shadow">
              <div className="w-24 h-24 bg-blue-500 rounded-full shadow-lg absolute -top-12 left-1/2 transform -translate-x-1/2" />
              <div className="mt-16 text-center">
                <h3 className="text-blue-800 text-2xl font-medium mb-4">
                  면접 연습 기록 관리
                </h3>
                <p className="text-gray-600 text-lg">
                  연습할 때마다 결과와 피드백이 기록되어 나의 성장 과정을 한눈에 확인하고 집중적인 개선이 가능합니다.
                </p>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 세 번째 섹션 - 통계 */}
      <section className="relative w-full min-h-[600px] py-16 bg-blue-50">
        <div className="max-w-7xl mx-auto px-4">
          <div className="text-center mb-16">
            <h2 className="text-4xl md:text-5xl font-bold text-blue-800 mb-8">
              집에서 편하게, AI와 완벽 면접 대비
            </h2>
            <p className="text-gray-600 text-xl md:text-2xl max-w-3xl mx-auto">
              AI 기술로 구현된 실제 같은 면접 환경, 당신의 잠재력을 이끌어낼 맞춤형 피드백
            </p>
          </div>

          {/* 통계 */}
          <div className="grid grid-cols-2 md:grid-cols-5 gap-8 text-center">
            <div>
              <div className="text-blue-600 text-6xl md:text-8xl font-light mb-4">15K+</div>
              <div className="text-blue-800 text-2xl">Students</div>
            </div>
            <div>
              <div className="text-blue-600 text-6xl md:text-8xl font-light mb-4">75%</div>
              <div className="text-blue-800 text-2xl">Total success</div>
            </div>
            <div>
              <div className="text-blue-600 text-6xl md:text-8xl font-light mb-4">35</div>
              <div className="text-blue-800 text-2xl">Main questions</div>
            </div>
            <div>
              <div className="text-blue-600 text-6xl md:text-8xl font-light mb-4">26</div>
              <div className="text-blue-800 text-2xl">Chief experts</div>
            </div>
            <div>
              <div className="text-blue-600 text-6xl md:text-8xl font-light mb-4">16</div>
              <div className="text-blue-800 text-2xl">Years of experience</div>
            </div>
          </div>
        </div>
      </section>

      <LoginModal 
        isOpen={isLoginModalOpen} 
        onClose={() => setIsLoginModalOpen(false)} 
      />
      <UploadNotification 
        isVisible={showUploadNotification}
        onClose={() => setShowUploadNotification(false)}
      />
    </div>
  );
};

export default Home;
 