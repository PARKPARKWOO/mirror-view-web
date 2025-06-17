import { useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import SocialLoginButton from './SocialLoginButton';

// 쿠키 유틸 함수
function getCookie(name: string): string | null {
  const value = `; ${document.cookie}`;
  const parts = value.split(`; ${name}=`);
  if (parts.length === 2) {
    return parts.pop()?.split(';').shift() || null;
  }
  return null;
}

export default function Login() {
  const navigate = useNavigate();
  const { login } = useAuth();

  const kakaoLoginUrl = process.env.NODE_ENV === 'development' 
    ? 'https://auth.platformholder.site/oauth2/authorization/4'
    : 'https://auth.platformholder.site/oauth2/authorization/4';

  const naverLoginUrl = process.env.NODE_ENV === 'development' 
    ? 'https://auth.platformholder.site/oauth2/authorization/7'
    : 'https://auth.platformholder.site/oauth2/authorization/7';

  useEffect(() => {
    const accessToken = getCookie('accessToken');
    const refreshToken = getCookie('refreshToken');

    console.log('Login - Received tokens from cookies:', { accessToken, refreshToken });
    console.log('Login - Full URL:', window.location.href);

    if (accessToken && refreshToken) {
      try {
        login({
          accessToken,
          refreshToken,
        });

        console.log('Login - Tokens loaded from cookies');
        navigate('/', { replace: true });
      } catch (error) {
        console.error('토큰 처리 실패:', error);
        navigate('/', { replace: true });
      }
    } else {
      console.log('Login - No tokens found in cookies');
      navigate('/', { replace: true });
    }
  }, [login, navigate]);

  const handleKakaoLogin = () => {
    window.location.href = kakaoLoginUrl;
  };

  const handleNaverLogin = () => {
    window.location.href = naverLoginUrl;
  };

  // 로딩 중에는 아무것도 표시하지 않음
  return null;
} 