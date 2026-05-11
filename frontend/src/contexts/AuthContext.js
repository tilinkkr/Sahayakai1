import React, { createContext, useContext, useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';

const AuthContext = createContext(null);

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};

export const AuthProvider = ({ children }) => {
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [teacherName, setTeacherName] = useState('');
  const [teacherGrade, setTeacherGradeState] = useState('');
  const [gradeSelected, setGradeSelected] = useState(false);
  const [loading, setLoading] = useState(true);
  const navigate = useNavigate();

  useEffect(() => {
    const checkAuth = () => {
      const token = localStorage.getItem('authToken');
      const storedName = localStorage.getItem('teacherName');
      const storedGrade = localStorage.getItem('teacherGrade');
      if (token && storedName) {
        setIsAuthenticated(true);
        setTeacherName(storedName);
        if (storedGrade) {
          setTeacherGradeState(storedGrade);
          setGradeSelected(true);
        }
      }
      setLoading(false);
    };
    checkAuth();
  }, []);

  const login = async (username, password) => {
    const normalizedUsername = username.trim().toLowerCase();
    const displayName = username.trim() || 'Teacher';
    if (normalizedUsername === 'teacher' && password === 'password123') {
      const mockToken = btoa(normalizedUsername + ':' + Date.now());
      localStorage.setItem('authToken', mockToken);
      localStorage.setItem('teacherName', displayName);
      localStorage.setItem('lastTeacherName', displayName);
      setIsAuthenticated(true);
      setTeacherName(displayName);
      const storedGrade = localStorage.getItem('teacherGrade');
      if (storedGrade) {
        setTeacherGradeState(storedGrade);
        setGradeSelected(true);
      } else {
        setGradeSelected(false);
      }
      return { success: true };
    } else {
      return { success: false, error: 'Invalid teacher name or password' };
    }
  };

  const updateTeacherGrade = (grade) => {
    localStorage.setItem('teacherGrade', grade);
    setTeacherGradeState(grade);
    setGradeSelected(true);
  };

  const logout = () => {
    localStorage.removeItem('authToken');
    localStorage.removeItem('teacherName');
    setIsAuthenticated(false);
    setTeacherName('');
    setGradeSelected(false);
    navigate('/login');
  };

  const value = {
    isAuthenticated,
    teacherName,
    teacherGrade,
    gradeSelected,
    loading,
    login,
    logout,
    updateTeacherGrade,
  };

  return (
    <AuthContext.Provider value={value}>
      {children}
    </AuthContext.Provider>
  );
};

export default AuthContext;
