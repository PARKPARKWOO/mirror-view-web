import { createContext, useContext, useState, useEffect } from 'react';
import { getCurrentUser, type UserData } from '../services/userService';

interface User {
  resumes: any[];
  portfolio: any[];
}

interface AuthContextType {
  isAuthenticated: boolean;
  user: User | null;
  login: (userData: { accessToken: string; refreshToken: string }) => Promise<void>;
  logout: () => void;
}

export const AuthContext = createContext<AuthContextType | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [isInitialized, setIsInitialized] = useState(false);

  const initializeAuth = async () => {
    try {
      const accessToken = localStorage.getItem('accessToken');
      const refreshToken = localStorage.getItem('refreshToken');
      
      console.log('Initializing Auth - Tokens:', { accessToken, refreshToken });
      
      if (accessToken && refreshToken) {
        try {
          const userInfo = await getCurrentUser();
          console.log('User Info loaded:', userInfo);
          
          setUser(userInfo);
          setIsAuthenticated(true);
        } catch (error) {
          console.error('사용자 정보 조회 실패:', error);
          setIsAuthenticated(true);
        }
      } else {
        console.log('No tokens found in localStorage');
        setIsAuthenticated(false);
        setUser(null);
      }
    } catch (error) {
      console.error('Auth initialization error:', error);
    } finally {
      setIsInitialized(true);
    }
  };

  useEffect(() => {
    initializeAuth();
  }, []);

  const login = async (userData: { accessToken: string; refreshToken: string }) => {
    try {
      localStorage.setItem('accessToken', userData.accessToken);
      localStorage.setItem('refreshToken', userData.refreshToken);
      
      setIsAuthenticated(true);
      
      const userInfo = await getCurrentUser();
      setUser(userInfo);
    } catch (error) {
      console.error('Login error:', error);
    }
  };

  const logout = () => {
    try {
      localStorage.removeItem('accessToken');
      localStorage.removeItem('refreshToken');
    } catch (error) {
      console.error('Logout error:', error);
    } finally {
      setIsAuthenticated(false);
      setUser(null);
    }
  };

  if (!isInitialized) {
    return <div className="flex justify-center items-center min-h-screen">
      <div className="animate-spin rounded-full h-12 w-12 border-t-2 border-b-2 border-green-500"></div>
    </div>;
  }

  const value = {
    isAuthenticated,
    user,
    login,
    logout,
  };

  return (
    <AuthContext.Provider value={value}>
      {children}
    </AuthContext.Provider>
  );
}

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}; 