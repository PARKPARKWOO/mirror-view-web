import React from 'react';
import kakaoImage from '../assets/kakao.png';
import naverImage from '../assets/naver.png';

interface SocialLoginButtonProps {
  provider: 'kakao' | 'naver';
  onClick: () => void;
}

const SocialLoginButton: React.FC<SocialLoginButtonProps> = ({ provider, onClick }) => {
  const buttonStyle: React.CSSProperties = {
    width: '48px',
    height: '48px',
    padding: '0',
    border: 'none',
    borderRadius: '50%',
    cursor: 'pointer',
    overflow: 'hidden',
    transition: 'transform 0.2s ease-in-out',
    backgroundColor: 'transparent',
  };

  const imageStyle: React.CSSProperties = {
    width: '100%',
    height: '100%',
    objectFit: 'cover' as const,
  };

  const getImageSrc = () => {
    switch (provider) {
      case 'kakao':
        return kakaoImage;
      case 'naver':
        return naverImage;
      default:
        return '';
    }
  };

  return (
    <button
      onClick={onClick}
      style={buttonStyle}
      onMouseEnter={(e) => {
        e.currentTarget.style.transform = 'scale(1.1)';
      }}
      onMouseLeave={(e) => {
        e.currentTarget.style.transform = 'scale(1)';
      }}
    >
      <img
        src={getImageSrc()}
        alt={`${provider} login`}
        style={imageStyle}
      />
    </button>
  );
};

export default SocialLoginButton; 