import React, { useEffect, useState } from 'react';
import { BrowserRouter as Router, Routes, Route, Navigate } from 'react-router-dom';
import Home from './components/Home';
import Interview from './components/Interview';
import Login from './components/Login';
import MyPage from './components/MyPage';
import ChatHistory from './components/ChatHistory';
import axiosInstance from './axiosInstance';

const App: React.FC = () => {
  const [user, setUser] = useState(null);

  useEffect(() => {
    const fetchUser = async () => {
      try {
        const response = await axiosInstance.get('/api/v1/users/me');
        console.log('User data fetched:', response.data);
        setUser(response.data);
      } catch (error) {
        console.error('Failed to fetch user', error);
      }
    };

    // 초기 사용자 정보 가져오기
    fetchUser();

    // 주기적으로 사용자 정보 갱신 (30초마다)
    const intervalId = setInterval(fetchUser, 30000);

    // 컴포넌트 언마운트 시 인터벌 정리
    return () => {
      clearInterval(intervalId);
    };
  }, []);

  return (
    <Router>
      <Routes>
        <Route path="/" element={<Home user={user} />} />
        <Route path="/interview" element={<Interview />} />
        <Route path="/interview/:roomId" element={<Interview />} />
        <Route path="/chat-history/:roomId" element={<ChatHistory />} />
        <Route path="/login" element={<Login />} />
        <Route path="/login/callback" element={<Navigate to="/" replace />} />
        <Route path="/mypage" element={<MyPage />} />
      </Routes>
    </Router>
  );
};

export default App;
