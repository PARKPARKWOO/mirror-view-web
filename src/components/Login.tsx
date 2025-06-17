import { useEffect } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import SocialLoginButton from './SocialLoginButton';

export default function Login() {
  const navigate = useNavigate();
  const location = useLocation();
  const { login } = useAuth();

  const kakaoLoginUrl = process.env.NODE_ENV === 'development' 
    ? 'https://auth.platformholder.site/oauth2/authorization/4'
    : 'https://auth.platformholder.site/oauth2/authorization/4';

  const naverLoginUrl = process.env.NODE_ENV === 'development' 
    ? 'https://auth.platformholder.site/oauth2/authorization/7'
    : 'https://auth.platformholder.site/oauth2/authorization/7';

  useEffect(() => {
    const searchParams = new URLSearchParams(location.search);
    const accessToken = searchParams.get('accessToken');
    const refreshToken = searchParams.get('refreshToken');

    console.log('Login - Received tokens:', { accessToken, refreshToken });
    console.log('Login - Full URL:', window.location.href);

    if (accessToken && refreshToken) {
      try {
        localStorage.setItem('accessToken', accessToken);
        localStorage.setItem('refreshToken', refreshToken);
        
        login({
          accessToken,
          refreshToken,
        });

        console.log('Login - Tokens saved to localStorage');
        navigate('/', { replace: true });
      } catch (error) {
        console.error('토큰 처리 실패:', error);
        navigate('/', { replace: true });
      }
    } else {
      console.log('Login - No tokens received');
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleKakaoLogin = () => {
    window.location.href = kakaoLoginUrl;
  };

  const handleNaverLogin = () => {
    window.location.href = naverLoginUrl;
  };

  return (
    <div className="flex flex-col items-center justify-center min-h-screen bg-gray-100">
      <div className="p-8 bg-white rounded-lg shadow-md">
        <h2 className="mb-6 text-2xl font-bold text-center text-gray-800">로그인</h2>
        <div className="flex gap-4 justify-center">
          <SocialLoginButton provider="kakao" onClick={handleKakaoLogin} />
          <SocialLoginButton provider="naver" onClick={handleNaverLogin} />
        </div>
      </div>
    </div>
  );
} 