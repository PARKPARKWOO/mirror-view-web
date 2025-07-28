import axiosInstance from '../axiosInstance';

export const getCurrentUser = async () => {
  try {
    const response = await axiosInstance.get('/api/v1/users/me');
    return response.data;
  } catch (error) {
    console.error('사용자 정보 조회 중 오류:', error);
    throw error;
  }
};

export const reissueToken = async (refreshToken: string) => {
  try {
    const response = await fetch('https://auth.platformholder.site/api/v1/auth/token/reissue', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'accept': '*/*'
      },
      body: JSON.stringify({ refreshToken })
    });
    const data = await response.json();
    if (data.success && data.data) {
      return data.data;
    }
    throw new Error('토큰 재발급 실패');
  } catch (error) {
    console.error('토큰 재발급 실패:', error);
    throw error;
  }
}; 