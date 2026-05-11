import React, { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';

const GRADE_OPTIONS = [
  { value: 'Grade 1', label: 'Grade 1', sub: 'Age 6–7' },
  { value: 'Grade 2', label: 'Grade 2', sub: 'Age 7–8' },
  { value: 'Grade 3', label: 'Grade 3', sub: 'Age 8–9' },
  { value: 'Grade 4', label: 'Grade 4', sub: 'Age 9–10' },
  { value: 'Grade 5', label: 'Grade 5', sub: 'Age 10–11' },
  { value: 'Grade 6', label: 'Grade 6', sub: 'Age 11–12' },
  { value: 'Grade 7', label: 'Grade 7', sub: 'Age 12–13' },
  { value: 'Grade 8', label: 'Grade 8', sub: 'Age 13–14' },
  { value: 'Multi-Grade', label: 'Multi-Grade', sub: 'Mixed class' },
];

const GradeWelcomeScreen = ({ teacherName, onGradeSelect }) => {
  const [selectedGrade, setSelectedGrade] = useState('');
  const [hovered, setHovered] = useState('');

  return (
    <div style={{
      position:'fixed',inset:0,zIndex:9999,
      background:'linear-gradient(135deg,#1b475d 0%,#244f61 40%,#2a5a44 100%)',
      display:'flex',alignItems:'center',justifyContent:'center',padding:'1rem',
    }}>
      <div style={{position:'absolute',width:320,height:320,borderRadius:'50%',
        background:'rgba(250,213,100,0.12)',top:'-80px',left:'-80px',
        filter:'blur(60px)',pointerEvents:'none'}} />
      <div style={{position:'absolute',width:280,height:280,borderRadius:'50%',
        background:'rgba(142,189,157,0.15)',bottom:'-60px',right:'-60px',
        filter:'blur(50px)',pointerEvents:'none'}} />

      <div style={{background:'rgba(255,253,248,0.97)',borderRadius:32,padding:'2.5rem 2rem',
        width:'100%',maxWidth:560,boxShadow:'0 40px 80px rgba(0,0,0,0.3)',position:'relative'}}>

        <div style={{display:'flex',alignItems:'center',gap:12,marginBottom:'1.5rem'}}>
          <div style={{width:44,height:44,borderRadius:14,
            background:'linear-gradient(135deg,#1B475D,#2a5a44)',
            display:'flex',alignItems:'center',justifyContent:'center',
            color:'#FAD564',fontWeight:900,fontSize:15,flexShrink:0}}>SA</div>
          <span style={{fontWeight:800,fontSize:18,color:'#1B475D'}}>Sahayak AI</span>
        </div>

        <div style={{marginBottom:'0.4rem'}}>
          <span style={{background:'rgba(250,213,100,0.2)',border:'1px solid rgba(250,213,100,0.4)',
            borderRadius:999,padding:'4px 12px',fontSize:12,fontWeight:700,
            color:'#8a6924',letterSpacing:'0.08em'}}>WELCOME BACK</span>
        </div>
        <h1 style={{fontSize:'clamp(1.5rem,4vw,2rem)',fontWeight:800,color:'#1e3a4a',margin:'0.5rem 0 0.4rem'}}>
          Good to see you, {teacherName}!
        </h1>
        <p style={{color:'#64748b',fontSize:15,lineHeight:1.6,marginBottom:'1.5rem'}}>
          Which class are you teaching today? Sahayak AI will prepare the right content for your students.
        </p>

        <div style={{display:'grid',gridTemplateColumns:'repeat(3,1fr)',gap:'0.6rem',marginBottom:'1.5rem'}}>
          {GRADE_OPTIONS.map(({value,label,sub}) => {
            const isSel = selectedGrade===value;
            const isHov = hovered===value;
            return (
              <button key={value} type="button"
                onClick={()=>setSelectedGrade(value)}
                onMouseEnter={()=>setHovered(value)}
                onMouseLeave={()=>setHovered('')}
                style={{
                  border:isSel?'2px solid #1B475D':'1.5px solid rgba(142,189,157,0.4)',
                  borderRadius:16,
                  background:isSel?'linear-gradient(135deg,#1B475D,#2a5a44)':isHov?'rgba(142,189,157,0.12)':'rgba(255,253,248,0.9)',
                  color:isSel?'#fffdf8':'#1e3a4a',
                  padding:'0.75rem 0.5rem',cursor:'pointer',transition:'all 160ms ease',
                  textAlign:'center',
                  transform:isSel?'translateY(-2px)':'none',
                  boxShadow:isSel?'0 8px 20px rgba(27,71,93,0.25)':'none',
                }}>
                <div style={{fontWeight:800,fontSize:value==='Multi-Grade'?12:15}}>{label}</div>
                <div style={{fontSize:11,opacity:0.75,marginTop:2}}>{sub}</div>
              </button>
            );
          })}
        </div>

        <button type="button" onClick={()=>selectedGrade&&onGradeSelect(selectedGrade)}
          disabled={!selectedGrade}
          style={{width:'100%',borderRadius:999,border:'none',
            background:selectedGrade?'linear-gradient(135deg,#1B475D,#2a5a44)':'rgba(203,213,225,0.7)',
            color:selectedGrade?'#fffdf8':'#94a3b8',
            padding:'0.9rem 1.5rem',fontWeight:700,fontSize:16,
            cursor:selectedGrade?'pointer':'not-allowed',transition:'all 180ms ease',
            boxShadow:selectedGrade?'0 6px 20px rgba(27,71,93,0.25)':'none'}}>
          {selectedGrade?`Enter as ${selectedGrade} Teacher →`:'Select your grade to continue'}
        </button>
        <p style={{textAlign:'center',fontSize:12,color:'#94a3b8',marginTop:'1rem'}}>
          You can change this anytime from the workspace
        </p>
      </div>
    </div>
  );
};

const LoginPage = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const { login, isAuthenticated, teacherName, gradeSelected, updateTeacherGrade } = useAuth();

  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [showGradeScreen, setShowGradeScreen] = useState(false);

  const from = location.state?.from?.pathname || '/library';

  useEffect(() => {
    if (isAuthenticated && gradeSelected) {
      navigate(from, { replace: true });
    } else if (isAuthenticated && !gradeSelected) {
      setShowGradeScreen(true);
    }
  }, [isAuthenticated, gradeSelected, from, navigate]);

  useEffect(() => {
    const remembered = localStorage.getItem('lastTeacherName');
    if (remembered) setUsername(remembered);
  }, []);

  const doLogin = async (user, pass) => {
    setError('');
    setLoading(true);
    try {
      const result = await login(user, pass);
      if (result.success) {
        const storedGrade = localStorage.getItem('teacherGrade');
        if (storedGrade) {
          navigate(from, { replace: true });
        } else {
          setShowGradeScreen(true);
        }
      } else {
        setError(result.error || 'Invalid credentials. Use: teacher / password123');
      }
    } catch {
      setError('Login failed. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    if (!username.trim()) { setError('Teacher name is required'); return; }
    if (!password) { setError('Password is required'); return; }
    doLogin(username, password);
  };

  const handleGradeSelect = (grade) => {
    updateTeacherGrade(grade);
    setShowGradeScreen(false);
    navigate(from, { replace: true });
  };

  if (showGradeScreen) {
    return <GradeWelcomeScreen teacherName={teacherName || username || 'Teacher'} onGradeSelect={handleGradeSelect} />;
  }

  return (
    <div style={{minHeight:'100vh',display:'flex',alignItems:'center',justifyContent:'center',padding:'1.5rem'}}>
      <div className="page-shell" style={{width:'100%'}}>
        <div style={{display:'grid',gap:'1.5rem',gridTemplateColumns:'repeat(auto-fit,minmax(300px,1fr))'}}>

          {/* LEFT: Branding */}
          <div className="teacher-panel" style={{
            padding:'2.5rem 2rem',overflow:'hidden',position:'relative',
            background:'linear-gradient(160deg,#1B475D 0%,#244f61 55%,#2a5a44 100%)',
            color:'#fffdf8',
          }}>
            <div style={{position:'absolute',width:240,height:240,borderRadius:'50%',
              background:'rgba(250,213,100,0.1)',top:-60,right:-60,filter:'blur(40px)',pointerEvents:'none'}} />
            <div style={{position:'absolute',width:180,height:180,borderRadius:'50%',
              background:'rgba(142,189,157,0.15)',bottom:40,left:-40,filter:'blur(30px)',pointerEvents:'none'}} />
            <div style={{position:'relative',zIndex:1}}>
              <div style={{display:'flex',alignItems:'center',gap:14,marginBottom:'2rem'}}>
                <div style={{width:52,height:52,borderRadius:16,background:'rgba(250,213,100,0.95)',
                  display:'flex',alignItems:'center',justifyContent:'center',
                  color:'#1B475D',fontWeight:900,fontSize:17,
                  boxShadow:'inset 0 -4px 0 rgba(27,71,93,0.2)'}}>SA</div>
                <div>
                  <div style={{fontWeight:900,fontSize:22,lineHeight:1}}>Sahayak AI</div>
                  <div style={{fontSize:12,opacity:0.75,marginTop:3}}>Teaching Companion</div>
                </div>
              </div>

              <h1 style={{fontSize:'clamp(1.6rem,3vw,2.2rem)',fontWeight:800,lineHeight:1.2,margin:'0 0 1rem'}}>
                Empowering rural teachers with AI
              </h1>
              <p style={{fontSize:15,lineHeight:1.7,opacity:0.85,marginBottom:'2rem'}}>
                Generate worksheets, quizzes, lesson plans, and reading evaluations in your local language — built for multi-grade classrooms.
              </p>

              <div style={{display:'flex',flexWrap:'wrap',gap:'0.6rem',marginBottom:'2rem'}}>
                {['Multilingual','Quiz Generator','Lesson Planner','Reading Eval','Classroom Board'].map(feat=>(
                  <span key={feat} style={{background:'rgba(255,255,255,0.12)',
                    border:'1px solid rgba(255,255,255,0.18)',borderRadius:999,
                    padding:'5px 12px',fontSize:12,fontWeight:600}}>{feat}</span>
                ))}
              </div>

              {/* Mini grade info */}
              <div style={{display:'grid',gridTemplateColumns:'repeat(4,1fr)',gap:'0.5rem',marginBottom:'1.5rem'}}>
                {['Gr 1–2','Gr 3–5','Gr 6–8','Multi'].map(g=>(
                  <div key={g} style={{background:'rgba(255,255,255,0.1)',borderRadius:12,
                    padding:'0.5rem',textAlign:'center',fontSize:12,fontWeight:700}}>{g}</div>
                ))}
              </div>

              <div style={{padding:'0.9rem 1.1rem',background:'rgba(250,213,100,0.15)',
                border:'1px solid rgba(250,213,100,0.25)',borderRadius:16,fontSize:13,lineHeight:1.6}}>
                <strong style={{color:'#FAD564'}}>Demo credentials:</strong> teacher / password123
              </div>
            </div>
          </div>

          {/* RIGHT: Form */}
          <div className="teacher-panel" style={{padding:'2.5rem 2rem'}}>
            <div style={{marginBottom:'2rem'}}>
              <p className="teacher-eyebrow">Teacher Sign-In</p>
              <h2 style={{fontSize:28,fontWeight:800,color:'#1e3a4a',margin:'0.4rem 0 0.6rem'}}>
                Welcome back
              </h2>
              <p style={{color:'#64748b',fontSize:14,lineHeight:1.6}}>
                Sign in to access your textbooks, teaching tools, and classroom workspace.
              </p>
            </div>

            {error && (
              <div style={{marginBottom:'1.25rem',padding:'0.75rem 1rem',borderRadius:16,
                background:'rgba(254,202,202,0.6)',border:'1px solid rgba(252,165,165,0.6)',
                color:'#991b1b',fontSize:14,fontWeight:500}}>{error}</div>
            )}

            <form onSubmit={handleSubmit} style={{display:'flex',flexDirection:'column',gap:'1.1rem'}}>
              <div>
                <label style={{display:'block',fontSize:13,fontWeight:700,color:'#374151',marginBottom:6}}>
                  Teacher Name
                </label>
                <input type="text" className="teacher-input"
                  value={username} onChange={e=>setUsername(e.target.value)}
                  placeholder="Enter your teacher name"
                  autoComplete="username" autoFocus disabled={loading} />
              </div>

              <div>
                <label style={{display:'block',fontSize:13,fontWeight:700,color:'#374151',marginBottom:6}}>
                  Password
                </label>
                <div style={{position:'relative'}}>
                  <input type={showPassword?'text':'password'} className="teacher-input"
                    value={password} onChange={e=>setPassword(e.target.value)}
                    placeholder="Enter your password"
                    style={{paddingRight:'4rem'}}
                    autoComplete="current-password" disabled={loading} />
                  <button type="button" onClick={()=>setShowPassword(v=>!v)}
                    style={{position:'absolute',insetInlineEnd:0,top:0,bottom:0,
                      padding:'0 1rem',background:'none',border:'none',
                      color:'#64748b',cursor:'pointer',fontSize:12,fontWeight:600}}>
                    {showPassword?'Hide':'Show'}
                  </button>
                </div>
              </div>

              {/* Quick fill */}
              <div style={{background:'linear-gradient(135deg,rgba(27,71,93,0.06),rgba(42,90,68,0.06))',
                border:'1px solid rgba(27,71,93,0.12)',borderRadius:16,padding:'0.75rem 1rem',
                display:'flex',justifyContent:'space-between',alignItems:'center',flexWrap:'wrap',gap:'0.5rem'}}>
                <div style={{fontSize:13,color:'#475569'}}>
                  <span style={{fontWeight:700}}>Username:</span> teacher &nbsp;·&nbsp; <span style={{fontWeight:700}}>Password:</span> password123
                </div>
                <button type="button"
                  onClick={()=>{setUsername('teacher');setPassword('password123');setError('');}}
                  disabled={loading}
                  style={{background:'rgba(27,71,93,0.1)',border:'1px solid rgba(27,71,93,0.15)',
                    borderRadius:999,padding:'4px 12px',fontSize:12,fontWeight:700,
                    color:'#1B475D',cursor:'pointer'}}>Fill</button>
              </div>

              <button type="submit" disabled={loading} className="teacher-btn-primary" style={{width:'100%',fontSize:16}}>
                {loading?'Signing in…':'Sign In'}
              </button>

              <button type="button" onClick={()=>doLogin('teacher','password123')}
                disabled={loading} className="teacher-btn-secondary" style={{width:'100%',fontSize:15}}>
                Quick Demo Access
              </button>
            </form>

            <div style={{marginTop:'1.5rem',padding:'0.75rem 1rem',
              background:'rgba(240,253,244,0.8)',border:'1px solid rgba(134,239,172,0.4)',
              borderRadius:14,fontSize:12,color:'#166534',lineHeight:1.6}}>
              <strong>Secure session</strong> — Your teaching data and uploaded textbooks are stored only on this device.
            </div>
          </div>

        </div>
      </div>
    </div>
  );
};

export default LoginPage;
