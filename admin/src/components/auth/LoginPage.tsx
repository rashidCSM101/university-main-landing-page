import React, { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Lock,
  Mail,
  ArrowRight,
  Sparkles,
  Eye,
  EyeOff,
  ShieldCheck,
} from 'lucide-react';
import { useAuth, OBFUSCATED_ADMIN_PATH } from '../../hooks/useAuth';
import type { ApiError } from '../../services/api';
import gsap from 'gsap';

import logoImg from '../../assets/logo.png';

export const LoginPage: React.FC = () => {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [totp, setTotp] = useState('');
  const [requires2fa, setRequires2fa] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState('');
  const { login, isAuthenticated } = useAuth();
  const navigate = useNavigate();
  const cardRef = useRef<HTMLDivElement>(null);
  const leftRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (isAuthenticated) {
      navigate(OBFUSCATED_ADMIN_PATH || '/', { replace: true });
    }
  }, [isAuthenticated, navigate]);

  useEffect(() => {
    const ctx = gsap.context(() => {
      gsap.from(leftRef.current, {
        opacity: 0,
        x: -30,
        duration: 0.8,
        ease: 'power3.out',
      });
      gsap.from(cardRef.current, {
        opacity: 0,
        y: 25,
        duration: 0.7,
        ease: 'power3.out',
        delay: 0.15,
      });
    });
    return () => ctx.revert();
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    if (!email || !password) {
      setError('Please enter your email and password.');
      return;
    }

    if (requires2fa && !totp.trim()) {
      setError('Please enter the 6-digit verification code from your authenticator app.');
      return;
    }

    setIsLoading(true);
    try {
      const loggedInUser = await login(email, password, requires2fa ? totp.trim() : undefined);
      setIsLoading(false);
      if (loggedInUser?.must_change_password) {
        navigate(`${OBFUSCATED_ADMIN_PATH}/my-profile`, { replace: true });
      } else {
        navigate(OBFUSCATED_ADMIN_PATH || '/', { replace: true });
      }
    } catch (err: unknown) {
      setIsLoading(false);
      const apiErr = err as ApiError;
      if (apiErr?.requires_2fa) {
        setRequires2fa(true);
        setError('Two-factor authentication is enabled on this account. Enter your 6-digit authenticator code to continue.');
      } else {
        setError(apiErr?.message || 'Authentication failed. Please check your credentials.');
      }
    }
  };

  return (
    <div className="login-page">
      {/* ── Left Ultra-Clean Luxury Minimalist Showcase ── */}
      <div ref={leftRef} className="login-left">
        <div className="dot-grid" />
        <div className="orb orb-1" />
        <div className="orb orb-2" />

        <div
          style={{
            position: 'relative',
            zIndex: 10,
            padding: '4rem 3rem',
            textAlign: 'center',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            maxWidth: '440px',
            width: '100%',
          }}
        >
          {/* Glowing Brand Icon */}
          <div
            style={{
              width: '84px',
              height: '84px',
              borderRadius: '26px',
              background: 'rgba(255, 255, 255, 0.08)',
              backdropFilter: 'blur(20px)',
              border: '1.5px solid rgba(255, 255, 255, 0.25)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              boxShadow: '0 20px 50px rgba(0, 200, 200, 0.2), 0 0 30px rgba(0,200,200,0.15)',
              marginBottom: '2rem',
            }}
          >
            <img
              src={logoImg}
              alt="WenClims Logo"
              style={{ height: '52px', width: 'auto', objectFit: 'contain' }}
            />
          </div>

          {/* Clean Typography */}
          <h1
            style={{
              fontFamily: 'Outfit, sans-serif',
              fontSize: '2.5rem',
              fontWeight: 800,
              color: '#ffffff',
              margin: '0 0 0.5rem 0',
              letterSpacing: '-0.02em',
            }}
          >
            WenClims
          </h1>

          <div
            style={{
              fontSize: '0.85rem',
              color: '#00C8C8',
              fontWeight: 700,
              letterSpacing: '0.22em',
              textTransform: 'uppercase',
              marginBottom: '1.5rem',
            }}
          >
            Weather &amp; Climate Services
          </div>

          <p
            style={{
              color: 'rgba(255, 255, 255, 0.65)',
              fontSize: '1rem',
              lineHeight: 1.6,
              margin: 0,
              fontWeight: 400,
            }}
          >
            Atmospheric Intelligence &amp; Regional Climate Console
          </p>
        </div>
      </div>

      {/* ── Right Minimalist Sign-In Card ── */}
      <div className="login-right">
        <div ref={cardRef} className="login-card">
          <div className="login-card-inner">
            {/* Header */}
            <div style={{ textAlign: 'center', marginBottom: '2rem' }}>
              <div
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '0.4rem',
                  color: '#0B1E3D',
                  fontWeight: 700,
                  fontSize: '0.75rem',
                  textTransform: 'uppercase',
                  letterSpacing: '0.1em',
                  background: 'rgba(11,30,61,0.06)',
                  padding: '0.35rem 0.85rem',
                  borderRadius: '999px',
                  marginBottom: '0.75rem',
                }}
              >
                <Sparkles size={14} color="#00C8C8" /> Only Members Can Access
              </div>
              <h2 style={{ fontFamily: 'Outfit, sans-serif', fontSize: '1.85rem', fontWeight: 800, color: '#0B1E3D', margin: 0, letterSpacing: '-0.02em' }}>
                Sign In
              </h2>
              <p style={{ color: '#6B7A95', fontSize: '0.875rem', marginTop: '0.4rem' }}>
                Enter your credentials to access your console
              </p>
            </div>

            {error && (
              <div
                style={{
                  background: 'rgba(239, 68, 68, 0.08)',
                  border: '1.5px solid rgba(239, 68, 68, 0.3)',
                  color: '#DC2626',
                  padding: '0.85rem 1rem',
                  borderRadius: '12px',
                  fontSize: '0.85rem',
                  marginBottom: '1.5rem',
                  textAlign: 'center',
                  fontWeight: 600,
                }}
              >
                {error}
              </div>
            )}

            <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '1.35rem' }}>
              {/* Email */}
              <div>
                <label style={{ display: 'block', fontSize: '0.825rem', fontWeight: 700, color: '#0B1E3D', marginBottom: '0.45rem' }}>
                  Email Address
                </label>
                <div style={{ position: 'relative' }}>
                  <Mail
                    size={18}
                    color="#9AA5BC"
                    style={{ position: 'absolute', left: '1rem', top: '50%', transform: 'translateY(-50%)', pointerEvents: 'none' }}
                  />
                  <input
                    type="email"
                    required
                    placeholder="name@wenclims.org"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="input-field"
                    style={{ paddingLeft: '2.75rem', height: '46px', fontSize: '0.9rem', borderRadius: '12px', border: '1.5px solid #E2E8F0' }}
                  />
                </div>
              </div>

              {/* Password */}
              <div>
                <label style={{ display: 'block', fontSize: '0.825rem', fontWeight: 700, color: '#0B1E3D', marginBottom: '0.45rem' }}>
                  Password
                </label>
                <div style={{ position: 'relative' }}>
                  <Lock
                    size={18}
                    color="#9AA5BC"
                    style={{ position: 'absolute', left: '1rem', top: '50%', transform: 'translateY(-50%)', pointerEvents: 'none' }}
                  />
                  <input
                    type={showPassword ? 'text' : 'password'}
                    required
                    placeholder="Enter your password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="input-field"
                    style={{ paddingLeft: '2.75rem', paddingRight: '2.75rem', height: '46px', fontSize: '0.9rem', borderRadius: '12px', border: '1.5px solid #E2E8F0' }}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    style={{
                      position: 'absolute',
                      right: '0.85rem',
                      top: '50%',
                      transform: 'translateY(-50%)',
                      background: 'transparent',
                      border: 'none',
                      color: '#9AA5BC',
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      padding: '0.25rem',
                    }}
                    title={showPassword ? 'Hide password' : 'Show password'}
                  >
                    {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                  </button>
                </div>
              </div>

              {/* Optional 2FA Verification Code Field */}
              {requires2fa && (
                <div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.45rem' }}>
                    <label style={{ fontSize: '0.825rem', fontWeight: 700, color: '#0B1E3D' }}>
                      2FA Authenticator Code
                    </label>
                    <button
                      type="button"
                      onClick={() => {
                        setRequires2fa(false);
                        setTotp('');
                        setError('');
                      }}
                      style={{
                        background: 'none',
                        border: 'none',
                        color: '#00A3A3',
                        fontSize: '0.75rem',
                        fontWeight: 700,
                        cursor: 'pointer',
                        padding: 0,
                      }}
                    >
                      Change account
                    </button>
                  </div>
                  <div style={{ position: 'relative' }}>
                    <ShieldCheck
                      size={18}
                      color="#00C8C8"
                      style={{ position: 'absolute', left: '1rem', top: '50%', transform: 'translateY(-50%)', pointerEvents: 'none' }}
                    />
                    <input
                      type="text"
                      inputMode="numeric"
                      pattern="[0-9]*"
                      maxLength={6}
                      autoComplete="one-time-code"
                      autoFocus
                      required
                      placeholder="Enter 6-digit TOTP code"
                      value={totp}
                      onChange={(e) => setTotp(e.target.value.replace(/\D/g, '').slice(0, 6))}
                      className="input-field"
                      style={{
                        paddingLeft: '2.75rem',
                        height: '46px',
                        fontSize: '1rem',
                        letterSpacing: '0.25em',
                        fontWeight: 700,
                        borderRadius: '12px',
                        border: '1.5px solid #00C8C8',
                      }}
                    />
                  </div>
                </div>
              )}

              {/* Submit Button */}
              <button
                type="submit"
                disabled={isLoading}
                className="btn-teal"
                style={{
                  width: '100%',
                  height: '48px',
                  marginTop: '0.5rem',
                  fontSize: '0.95rem',
                  fontWeight: 700,
                  borderRadius: '12px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '0.5rem',
                  boxShadow: '0 8px 20px rgba(0, 200, 200, 0.25)',
                }}
              >
                {isLoading ? (
                  <span>Authenticating...</span>
                ) : (
                  <>
                    <span>{requires2fa ? 'Verify & Sign In' : 'Login'}</span>
                    <ArrowRight size={18} />
                  </>
                )}
              </button>
            </form>
                
            {/* Footer */}
            <div style={{ marginTop: '2.25rem', paddingTop: '1.25rem', borderTop: '1px solid #F1F5F9', textAlign: 'center', fontSize: '0.775rem', color: '#94A3B8' }}>
              &copy; {new Date().getFullYear()} WenClims &middot; Authorized Access Only
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
