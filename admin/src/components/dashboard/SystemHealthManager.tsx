import React, { useState, useEffect } from 'react';
import { api, getAccessToken } from '../../services/api';
import { Download, Activity, CheckCircle, Database, Server, RefreshCw, AlertTriangle } from 'lucide-react';
import { useToast } from '../../context/ToastContext';

export const SystemHealthManager: React.FC = () => {
  const toast = useToast();
  const [health, setHealth] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [downloading, setDownloading] = useState(false);

  const loadHealth = async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await api.getSystemHealth();
      setHealth(data);
    } catch (err: any) {
      setHealth(null);
      setError(err?.message || 'Failed to load system health metrics.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadHealth();
  }, []);

  const handleDownloadBackup = async () => {
    setDownloading(true);
    let objectUrl: string | null = null;
    try {
      const backupUrl = api.downloadDbBackupUrl();
      const token = getAccessToken();
      const headers: Record<string, string> = {};
      if (token) {
        headers['Authorization'] = `Bearer ${token}`;
      }

      const res = await fetch(backupUrl, {
        method: 'GET',
        credentials: 'include',
        headers,
      });

      if (!res.ok) {
        let errorMessage = `Backup download failed (HTTP ${res.status}).`;
        try {
          const text = await res.text();
          if (text) {
            const parsed = JSON.parse(text);
            if (parsed?.error) errorMessage = parsed.error;
          }
        } catch {
          // Non-JSON error response
        }

        if (res.status === 401) {
          window.dispatchEvent(
            new CustomEvent('sessionExpired', {
              detail: { message: 'Your admin session has expired. Please log in again.' },
            })
          );
        }
        throw new Error(errorMessage);
      }

      const blob = await res.blob();
      objectUrl = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = objectUrl;
      a.download = `wenclims_db_backup_${new Date().toISOString().split('T')[0]}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      toast.success('Database backup downloaded successfully!');
    } catch (err: any) {
      toast.error('Failed to download database backup', err?.message || 'Unexpected error');
    } finally {
      if (objectUrl) {
        window.URL.revokeObjectURL(objectUrl);
      }
      setDownloading(false);
    }
  };

  const formatUptime = (seconds?: number) => {
    if (typeof seconds !== 'number' || Number.isNaN(seconds)) return '--';
    return `${Math.floor(seconds / 3600)}h ${Math.floor((seconds % 3600) / 60)}m`;
  };

  return (
    <div className="admin-content">
      <div className="page-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '1rem', marginBottom: '1.5rem' }}>
        <div>
          <h1 className="page-title" style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <Activity size={28} color="#00C8C8" />
            <span>Database Backup &amp; System Health Snapshot</span>
          </h1>
          <p className="page-subtitle">One-click database export, real-time connection latency, and system health status</p>
        </div>

        <div style={{ display: 'flex', gap: '0.75rem' }}>
          <button onClick={loadHealth} disabled={loading} className="btn-ghost" style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem' }}>
            <RefreshCw size={16} /> Refresh Metrics
          </button>
          <button onClick={handleDownloadBackup} disabled={downloading} className="btn-teal" style={{ display: 'inline-flex', alignItems: 'center', gap: '0.5rem', padding: '0.65rem 1.4rem' }}>
            <Download size={16} />
            <span>{downloading ? 'Generating Snapshot...' : 'Download DB Backup (.json)'}</span>
          </button>
        </div>
      </div>

      {error && (
        <div
          style={{
            background: '#FEF2F2',
            border: '1.5px solid #FCA5A5',
            borderRadius: '14px',
            padding: '1rem 1.25rem',
            marginBottom: '1.5rem',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '1rem',
            flexWrap: 'wrap',
            color: '#991B1B',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', fontWeight: 600, fontSize: '0.875rem' }}>
            <AlertTriangle size={18} color="#DC2626" />
            <span>{error}</span>
          </div>
          <button onClick={loadHealth} className="btn-ghost" style={{ border: '1px solid #FCA5A5', color: '#991B1B', fontWeight: 700, padding: '0.35rem 0.85rem', fontSize: '0.8rem' }}>
            Retry
          </button>
        </div>
      )}

      {/* Grid Status Widgets */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '1.25rem', marginBottom: '2rem' }}>
        {/* Status Card */}
        <div className="card" style={{ padding: '1.5rem', background: '#fff', border: '1px solid #E2E8F4', borderRadius: '16px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', marginBottom: '1rem' }}>
            <div style={{ width: '42px', height: '42px', borderRadius: '12px', background: health ? 'rgba(16,185,129,0.12)' : 'rgba(239,68,68,0.12)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <CheckCircle size={22} color={health ? '#10B981' : '#EF4444'} />
            </div>
            <div>
              <div style={{ fontSize: '0.75rem', color: '#6B7A95', fontWeight: 600 }}>SYSTEM STATUS</div>
              <div style={{ fontSize: '1.2rem', fontWeight: 800, color: '#0B1E3D', textTransform: 'capitalize' }}>
                {loading ? 'Checking...' : health?.status || 'Unavailable'}
              </div>
            </div>
          </div>
          <div style={{ fontSize: '0.8rem', color: health ? '#047857' : '#991B1B', fontWeight: 600 }}>
            {loading ? 'Querying server...' : health ? 'All services functioning normal' : 'Unable to reach health endpoint'}
          </div>
        </div>

        {/* Database Latency */}
        <div className="card" style={{ padding: '1.5rem', background: '#fff', border: '1px solid #E2E8F4', borderRadius: '16px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', marginBottom: '1rem' }}>
            <div style={{ width: '42px', height: '42px', borderRadius: '12px', background: 'rgba(0,200,200,0.12)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <Database size={22} color="#00C8C8" />
            </div>
            <div>
              <div style={{ fontSize: '0.75rem', color: '#6B7A95', fontWeight: 600 }}>DATABASE LATENCY</div>
              <div style={{ fontSize: '1.2rem', fontWeight: 800, color: '#0B1E3D' }}>
                {loading ? '...' : health?.latency_ms !== undefined ? `${health.latency_ms} ms` : '--'}
              </div>
            </div>
          </div>
          <div style={{ fontSize: '0.8rem', color: health?.db_status === 'connected' ? '#48b302' : '#64748B', fontWeight: 600 }}>
            {health?.db_status === 'connected' ? 'PostgreSQL Connection Active' : 'Status unavailable'}
          </div>
        </div>

        {/* Server Uptime */}
        <div className="card" style={{ padding: '1.5rem', background: '#fff', border: '1px solid #E2E8F4', borderRadius: '16px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', marginBottom: '1rem' }}>
            <div style={{ width: '42px', height: '42px', borderRadius: '12px', background: 'rgba(59,130,246,0.12)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <Server size={22} color="#3B82F6" />
            </div>
            <div>
              <div style={{ fontSize: '0.75rem', color: '#6B7A95', fontWeight: 600 }}>SERVER UPTIME</div>
              <div style={{ fontSize: '1.2rem', fontWeight: 800, color: '#0B1E3D' }}>
                {loading ? '...' : formatUptime(health?.uptime_seconds)}
              </div>
            </div>
          </div>
          <div style={{ fontSize: '0.8rem', color: '#1D4ED8', fontWeight: 600 }}>
            {health ? 'Express API Node Active' : 'Status unavailable'}
          </div>
        </div>
      </div>

      {/* Database Table Record Counts */}
      <div className="card" style={{ padding: '1.75rem', borderRadius: '16px' }}>
        <h3 style={{ fontFamily: 'Outfit, sans-serif', fontSize: '1.15rem', fontWeight: 700, color: '#0B1E3D', marginBottom: '1.25rem' }}>
          Database Record Counts Snapshot
        </h3>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '1rem' }}>
          <div style={{ background: '#F8FAFC', padding: '1rem 1.25rem', borderRadius: '12px', border: '1px solid #E2E8F4' }}>
            <div style={{ fontSize: '0.75rem', color: '#6B7A95', fontWeight: 600 }}>USER ACCOUNTS</div>
            <div style={{ fontSize: '1.6rem', fontWeight: 800, color: '#0B1E3D' }}>{health?.counts?.users ?? '--'}</div>
          </div>

          <div style={{ background: '#F8FAFC', padding: '1rem 1.25rem', borderRadius: '12px', border: '1px solid #E2E8F4' }}>
            <div style={{ fontSize: '0.75rem', color: '#6B7A95', fontWeight: 600 }}>BLOGS &amp; MEDIA</div>
            <div style={{ fontSize: '1.6rem', fontWeight: 800, color: '#0B1E3D' }}>{health?.counts?.media ?? '--'}</div>
          </div>

          <div style={{ background: '#F8FAFC', padding: '1rem 1.25rem', borderRadius: '12px', border: '1px solid #E2E8F4' }}>
            <div style={{ fontSize: '0.75rem', color: '#6B7A95', fontWeight: 600 }}>RESEARCH PAPERS</div>
            <div style={{ fontSize: '1.6rem', fontWeight: 800, color: '#0B1E3D' }}>{health?.counts?.publications ?? '--'}</div>
          </div>

          <div style={{ background: '#F8FAFC', padding: '1rem 1.25rem', borderRadius: '12px', border: '1px solid #E2E8F4' }}>
            <div style={{ fontSize: '0.75rem', color: '#6B7A95', fontWeight: 600 }}>ACTIVE PROJECTS</div>
            <div style={{ fontSize: '1.6rem', fontWeight: 800, color: '#0B1E3D' }}>{health?.counts?.projects ?? '--'}</div>
          </div>
        </div>
      </div>
    </div>
  );
};
