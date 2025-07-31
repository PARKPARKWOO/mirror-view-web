import axiosInstance from '../axiosInstance';

export interface Resume {
  id: number;
  userId: string;
  fileAlias: string;
  url: string;
  uploadedAt: string;
}

export interface Portfolio {
  id: number;
  userId: string;
  fileAlias: string;
  url: string;
  uploadedAt: string;
}

export interface UserData {
  resumes: Resume[];
  portfolio: Portfolio[];
}

export interface UserResponse {
  data: UserData;
  success: boolean;
}

export const getCurrentUser = async (): Promise<UserData> => {
  try {
    const response = await axiosInstance.get<UserResponse>('/api/v1/users/me');
    return response.data.data;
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