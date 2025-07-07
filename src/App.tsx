import React, { useEffect } from 'react';
import { BrowserRouter as Router, Routes, Route, Navigate } from 'react-router-dom';
import Home from './components/Home';
import Interview from './components/Interview';
import Login from './components/Login';
import { websocketService } from './utils/websocket';

const App: React.FC = () => {
  useEffect(() => {
    // WebSocket 연결 초기화
    websocketService.connect();

    // 컴포넌트 언마운트 시 WebSocket 연결 해제
    return () => {
      websocketService.disconnect();
    };
  }, []);

  return (
    <Router>
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/interview" element={<Interview />} />
        <Route path="/login" element={<Login />} />
        <Route path="/login/callback" element={<Navigate to="/" replace />} />
      </Routes>
    </Router>
  );
};

export default App;
