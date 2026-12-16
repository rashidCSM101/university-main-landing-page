import React, { useEffect, useRef, useState, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  FileText,
  BookOpen,
  FolderKanban,
  Wrench,
  TrendingUp,
  Plus,
  Clock,
  Sparkles,
  ArrowUpRight,
  BarChart3,
  PieChart,
  UserCheck,
  AlertTriangle,
} from 'lucide-react';
import gsap from 'gsap';

import * as am5 from '@amcharts/amcharts5';
import * as am5xy from '@amcharts/amcharts5/xy';
import * as am5percent from '@amcharts/amcharts5/percent';
import am5themes_Animated from '@amcharts/amcharts5/themes/Animated';

import { OBFUSCATED_ADMIN_PATH, useAuth } from '../../hooks/useAuth';
import { api } from '../../services/api';

interface DashboardActivity {
  id: string;
  title: string;
  category: string;
  time: string;
  user: string;
  status: string;
  link: string;
}

export const DashboardHome: React.FC = () => {
  const { user } = useAuth();
  const navigate = useNavigate();
  const containerRef = useRef<HTMLDivElement>(null);
  const xyChartRef = useRef<HTMLDivElement>(null);
  const pieChartRef = useRef<HTMLDivElement>(null);

  const isSuperAdmin = user?.role === 'super_admin';
  const isPowerUser = isSuperAdmin || user?.role === 'admin';

  const [counts, setCounts] = useState<{
    mediaCount?: number;
    pubCount?: number;
    projectCount?: number;
    toolsCount?: number;
  }>({});
  const [recentActivities, setRecentActivities] = useState<DashboardActivity[]>([]);
  const [mediaBreakdown, setMediaBreakdown] = useState<Array<{ category: string; value: number }>>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadDashboardData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [mediaRes, pubsRes, projectsRes, toolsRes, healthRes, logsRes] = await Promise.allSettled([
        api.getAdminMedia(),
        api.getAdminPublications(),
        isPowerUser ? api.getAdminProjects() : Promise.resolve(null),
        isPowerUser ? api.getAdminTools() : Promise.resolve(null),
        isSuperAdmin ? api.getSystemHealth() : Promise.resolve(null),
        isSuperAdmin ? api.getAuditLogs() : Promise.resolve(null),
      ]);

      const anyCoreFailed =
        mediaRes.status === 'rejected' &&
        pubsRes.status === 'rejected' &&
        (!isSuperAdmin || healthRes.status === 'rejected');

      if (anyCoreFailed) {
        const firstErr =
          (mediaRes.status === 'rejected' && mediaRes.reason?.message) ||
          (pubsRes.status === 'rejected' && pubsRes.reason?.message) ||
          'Unable to load dashboard metrics from the server.';
        setError(firstErr);
        setCounts({});
        setRecentActivities([]);
        setMediaBreakdown([]);
        return;
      }

      const mediaList = mediaRes.status === 'fulfilled' && Array.isArray(mediaRes.value) ? mediaRes.value : [];
      const pubsList = pubsRes.status === 'fulfilled' && Array.isArray(pubsRes.value) ? pubsRes.value : [];
      const projectsList = projectsRes.status === 'fulfilled' && Array.isArray(projectsRes.value) ? projectsRes.value : null;
      const toolsList = toolsRes.status === 'fulfilled' && Array.isArray(toolsRes.value) ? toolsRes.value : null;
      const healthData = healthRes.status === 'fulfilled' ? healthRes.value : null;
      const logsList = logsRes.status === 'fulfilled' && Array.isArray(logsRes.value) ? logsRes.value : [];

      setCounts({
        mediaCount: healthData?.counts?.media ?? mediaList.length,
        pubCount: healthData?.counts?.publications ?? pubsList.length,
        projectCount: healthData?.counts?.projects ?? (projectsList ? projectsList.length : undefined),
        toolsCount: toolsList ? toolsList.length : undefined,
      });

      // Compute real content breakdown for pie chart
      const typeCounts: Record<string, number> = {
        'Blogs & Articles': mediaList.filter((m: any) => m.type === 'blog').length,
        'Research Papers': pubsList.length,
        'Talkshow Videos': mediaList.filter((m: any) => m.type === 'talkshow').length,
        Podcasts: mediaList.filter((m: any) => m.type === 'podcast').length,
        Documentaries: mediaList.filter((m: any) => m.type === 'documentary').length,
      };
      setMediaBreakdown(
        Object.entries(typeCounts)
          .filter(([, v]) => v > 0)
          .map(([category, value]) => ({ category, value }))
      );

      // Build real recent activity feed
      if (isSuperAdmin && logsList.length > 0) {
        setRecentActivities(
          logsList.slice(0, 6).map((log: any, idx: number) => ({
            id: String(log.id || idx),
            title: (log.action || 'System Event').replace(/_/g, ' '),
            category: log.entity || 'System',
            time: log.created_at ? new Date(log.created_at).toLocaleString() : 'Recent',
            user: log.user_email || 'Admin User',
            status: (log.action || '').includes('DELETE') || (log.action || '').includes('FAILED') ? 'alert' : 'logged',
            link: `${OBFUSCATED_ADMIN_PATH}/audit`,
          }))
        );
      } else {
        const recentContent: DashboardActivity[] = [
          ...mediaList.slice(0, 3).map((m: any) => ({
            id: `media-${m.id}`,
            title: m.title || 'Untitled Media',
            category: m.type || 'Media',
            time: m.created_at ? new Date(m.created_at).toLocaleDateString() : 'Recent',
            user: m.author_name || 'Author',
            status: m.status || 'published',
            link: `${OBFUSCATED_ADMIN_PATH}/media`,
          })),
          ...pubsList.slice(0, 3).map((p: any) => ({
            id: `pub-${p.id}`,
            title: p.title || 'Untitled Publication',
            category: 'Publications',
            time: p.published_date || 'Recent',
            user: p.author_name || 'Author',
            status: p.status || 'published',
            link: `${OBFUSCATED_ADMIN_PATH}/publications`,
          })),
        ];
        setRecentActivities(recentContent.slice(0, 5));
      }
    } catch (err: any) {
      setError(err?.message || 'Failed to load dashboard overview.');
      setCounts({});
      setRecentActivities([]);
      setMediaBreakdown([]);
    } finally {
      setLoading(false);
    }
  }, [isPowerUser, isSuperAdmin]);

  useEffect(() => {
    loadDashboardData();
  }, [loadDashboardData]);

  useEffect(() => {
    const ctx = gsap.context(() => {
      gsap.from('.stat-card', {
        opacity: 0,
        y: 20,
        stagger: 0.08,
        duration: 0.5,
        ease: 'power2.out',
      });
      gsap.from('.dashboard-widget', {
        opacity: 0,
        y: 25,
        stagger: 0.12,
        duration: 0.6,
        ease: 'power2.out',
        delay: 0.2,
      });
    }, containerRef);

    return () => ctx.revert();
  }, []);

  // amCharts 5 Setup: Platform Inventory Bar Chart (backed by live counts)
  useEffect(() => {
    if (!xyChartRef.current) return;

    const root = am5.Root.new(xyChartRef.current);
    root._logo?.dispose();
    root.setThemes([am5themes_Animated.new(root)]);

    const chart = root.container.children.push(
      am5xy.XYChart.new(root, {
        panX: false,
        panY: false,
      })
    );

    const xAxis = chart.xAxes.push(
      am5xy.CategoryAxis.new(root, {
        categoryField: 'section',
        renderer: am5xy.AxisRendererX.new(root, { minGridDistance: 30 }),
        tooltip: am5.Tooltip.new(root, {}),
      })
    );

    const yAxis = chart.yAxes.push(
      am5xy.ValueAxis.new(root, {
        min: 0,
        renderer: am5xy.AxisRendererY.new(root, {}),
      })
    );

    const chartData = [
      { section: 'Media', total: counts.mediaCount ?? 0 },
      { section: 'Publications', total: counts.pubCount ?? 0 },
      ...(isPowerUser ? [{ section: 'Projects', total: counts.projectCount ?? 0 }] : []),
      ...(isPowerUser ? [{ section: 'Tools', total: counts.toolsCount ?? 0 }] : []),
    ];

    xAxis.data.setAll(chartData);

    const series = chart.series.push(
      am5xy.ColumnSeries.new(root, {
        name: 'Records',
        xAxis,
        yAxis,
        valueYField: 'total',
        categoryXField: 'section',
        fill: am5.color('#00C8C8'),
        stroke: am5.color('#00A3A3'),
        tooltip: am5.Tooltip.new(root, {
          labelText: '[bold]{categoryX}[/]: {valueY}',
        }),
      })
    );

    series.columns.template.setAll({
      cornerRadiusTL: 8,
      cornerRadiusTR: 8,
      maxWidth: 56,
    });
    series.data.setAll(chartData);
    series.appear(800);
    chart.appear(800, 100);

    return () => {
      root.dispose();
    };
  }, [counts, isPowerUser]);

  // amCharts 5 Setup: Content Distribution Donut Chart (live counts)
  useEffect(() => {
    if (!pieChartRef.current || mediaBreakdown.length === 0) return;

    const root = am5.Root.new(pieChartRef.current);
    root._logo?.dispose();
    root.setThemes([am5themes_Animated.new(root)]);

    const chart = root.container.children.push(
      am5percent.PieChart.new(root, {
        innerRadius: am5.percent(55),
        layout: root.verticalLayout,
      })
    );

    const series = chart.series.push(
      am5percent.PieSeries.new(root, {
        valueField: 'value',
        categoryField: 'category',
      })
    );

    series.get('colors')?.set('colors', [
      am5.color('#00C8C8'),
      am5.color('#1A3461'),
      am5.color('#E8C547'),
      am5.color('#22c55e'),
      am5.color('#8b5cf6'),
    ]);

    series.data.setAll(mediaBreakdown);
    series.labels.template.set('forceHidden', true);
    series.ticks.template.set('forceHidden', true);

    const legend = chart.children.push(
      am5.Legend.new(root, {
        centerX: am5.p50,
        x: am5.p50,
        marginTop: 15,
        marginBottom: 15,
      })
    );

    legend.data.setAll(series.slices.values);
    series.appear(800, 100);

    return () => {
      root.dispose();
    };
  }, [mediaBreakdown]);

  const stats = [
    {
      label: 'Published Blogs & Media',
      value: loading ? '...' : counts.mediaCount !== undefined ? String(counts.mediaCount) : '--',
      change: 'Live database count',
      icon: FileText,
      iconBg: '#00A3A3',
      iconColor: '#FFFFFF',
      accentColor: '#00A3A3',
      badgeBg: 'rgba(0,163,163,0.12)',
      badgeColor: '#00A3A3',
      link: `${OBFUSCATED_ADMIN_PATH}/media`,
    },
    {
      label: 'Publications & Reports',
      value: loading ? '...' : counts.pubCount !== undefined ? String(counts.pubCount) : '--',
      change: 'Active research',
      icon: BookOpen,
      iconBg: '#2563EB',
      iconColor: '#FFFFFF',
      accentColor: '#2563EB',
      badgeBg: 'rgba(37,99,235,0.12)',
      badgeColor: '#1D4ED8',
      link: `${OBFUSCATED_ADMIN_PATH}/publications`,
    },
    ...(isPowerUser
      ? [
          {
            label: 'Active Projects & Grants',
            value: loading ? '...' : counts.projectCount !== undefined ? String(counts.projectCount) : '--',
            change: 'Ongoing regional',
            icon: FolderKanban,
            iconBg: '#D97706',
            iconColor: '#FFFFFF',
            accentColor: '#D97706',
            badgeBg: 'rgba(217,119,6,0.15)',
            badgeColor: '#B45309',
            link: `${OBFUSCATED_ADMIN_PATH}/projects`,
          },
          {
            label: 'Sector Tools Active',
            value: loading ? '...' : counts.toolsCount !== undefined ? String(counts.toolsCount) : '--',
            change: 'Registered tools',
            icon: Wrench,
            iconBg: '#059669',
            iconColor: '#FFFFFF',
            accentColor: '#059669',
            badgeBg: 'rgba(5,150,105,0.12)',
            badgeColor: '#047857',
            link: `${OBFUSCATED_ADMIN_PATH}/tools`,
          },
        ]
      : []),
  ];

  const quickActions = [
    { name: 'My Profile & Bio', icon: UserCheck, desc: 'Edit bio, qualification, specialization & photo', link: `${OBFUSCATED_ADMIN_PATH}/my-profile` },
    { name: 'New Blog Post', icon: FileText, desc: 'Rich text article for Media Hub', link: `${OBFUSCATED_ADMIN_PATH}/media` },
    { name: 'Add Publication', icon: BookOpen, desc: 'Peer-reviewed research or policy report', link: `${OBFUSCATED_ADMIN_PATH}/publications` },
    ...(isPowerUser
      ? [
          { name: 'Create Project', icon: FolderKanban, desc: 'Funder grant or climate initiative', link: `${OBFUSCATED_ADMIN_PATH}/projects` },
          { name: 'Update Sector Tool', icon: Wrench, desc: 'Interactive climate model tool link', link: `${OBFUSCATED_ADMIN_PATH}/tools` },
        ]
      : []),
  ];

  return (
    <div ref={containerRef} className="admin-content" style={{ maxWidth: '100%', width: '100%' }}>
      {/* Top Welcome Banner */}
      <div
        className="glass-panel"
        style={{
          padding: '1.75rem 2rem',
          marginBottom: '1.75rem',
          background: '#0B1E3D',
          color: '#fff',
          border: '1px solid rgba(255,255,255,0.08)',
          position: 'relative',
          overflow: 'hidden',
          borderRadius: '16px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '1rem', position: 'relative', zIndex: 2 }}>
          <div>
            <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem', color: '#00C8C8', fontWeight: 700, fontSize: '0.75rem', textTransform: 'uppercase', letterSpacing: '0.12em', marginBottom: '0.5rem' }}>
              <Sparkles size={14} /> Control Dashboard
            </div>
            <h1 style={{ fontFamily: 'Outfit, sans-serif', fontSize: '1.85rem', fontWeight: 800, color: '#fff', margin: 0 }}>
              Welcome back, {user?.name || 'Admin User'}
            </h1>
            <p style={{ color: 'rgba(255,255,255,0.7)', fontSize: '0.9rem', marginTop: '0.35rem', maxWidth: '600px' }}>
              Manage climate research feeds, media publications, and platform content from one console.
            </p>
          </div>

          <div style={{ display: 'flex', gap: '0.75rem' }}>
            <button
              onClick={() => navigate(`${OBFUSCATED_ADMIN_PATH}/media`)}
              className="btn-teal"
              style={{ padding: '0.65rem 1.25rem', display: 'flex', alignItems: 'center', gap: '0.5rem', cursor: 'pointer' }}
            >
              <Plus size={16} /> Quick Publish
            </button>
          </div>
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
          <button onClick={loadDashboardData} className="btn-ghost" style={{ border: '1px solid #FCA5A5', color: '#991B1B', fontWeight: 700, padding: '0.35rem 0.85rem', fontSize: '0.8rem' }}>
            Retry
          </button>
        </div>
      )}

      {/* Responsive Stat Cards Grid */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: '1.25rem', marginBottom: '2rem' }}>
        {stats.map((stat, i) => {
          const Icon = stat.icon;
          return (
            <div
              key={i}
              className="stat-card"
              onClick={() => navigate(stat.link)}
              style={{
                background: '#ffffff',
                borderRadius: '16px',
                padding: '1.35rem',
                border: '1px solid #E2E8F4',
                boxShadow: '0 4px 12px rgba(11,30,61,0.06)',
                position: 'relative',
                overflow: 'hidden',
                cursor: 'pointer',
                transition: 'all 0.2s cubic-bezier(0.4, 0, 0.2, 1)',
              }}
              onMouseEnter={(e) => {
                e.currentTarget.style.transform = 'translateY(-4px)';
                e.currentTarget.style.boxShadow = '0 12px 28px rgba(11,30,61,0.14)';
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.transform = 'none';
                e.currentTarget.style.boxShadow = '0 4px 12px rgba(11,30,61,0.06)';
              }}
            >
              <div style={{ height: '4px', position: 'absolute', top: 0, left: 0, right: 0, background: stat.accentColor }} />
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '0.85rem' }}>
                <div style={{ width: '46px', height: '46px', borderRadius: '12px', background: stat.iconBg, display: 'flex', alignItems: 'center', justifyContent: 'center', boxShadow: '0 4px 10px rgba(0,0,0,0.12)' }}>
                  <Icon size={22} color={stat.iconColor} />
                </div>
                <span style={{ fontSize: '0.7rem', fontWeight: 700, padding: '0.2rem 0.6rem', borderRadius: '20px', background: stat.badgeBg, color: stat.badgeColor, letterSpacing: '0.05em' }}>
                  LIVE
                </span>
              </div>
              <div style={{ fontFamily: 'Outfit, sans-serif', fontSize: '2.35rem', fontWeight: 800, color: '#0B1E3D', lineHeight: 1.1, marginBottom: '0.25rem' }}>
                {stat.value}
              </div>
              <div style={{ fontSize: '0.875rem', fontWeight: 700, color: '#1E293B', marginBottom: '0.5rem' }}>
                {stat.label}
              </div>
              <div style={{ fontSize: '0.75rem', fontWeight: 700, color: stat.badgeColor, display: 'flex', alignItems: 'center', gap: '0.3rem' }}>
                <TrendingUp size={14} /> {stat.change}
              </div>
            </div>
          );
        })}
      </div>

      {/* amCharts 5 Interactive Analytics Section */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: '1.5rem', marginBottom: '2rem' }}>
        <div className="dashboard-widget" style={{ background: '#ffffff', borderRadius: '16px', border: '1px solid #E2E8F4', padding: '1.5rem', boxShadow: '0 2px 8px rgba(11,30,61,0.05)' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem' }}>
            <div>
              <h3 style={{ fontFamily: 'Outfit, sans-serif', fontSize: '1.15rem', fontWeight: 700, color: '#0B1E3D', margin: 0, display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <BarChart3 size={18} color="#00C8C8" /> Live Content Inventory
              </h3>
              <p style={{ fontSize: '0.8rem', color: '#6B7A95', margin: 0 }}>Current records stored across portal modules</p>
            </div>
          </div>
          <div ref={xyChartRef} style={{ width: '100%', height: '280px' }} />
        </div>

        <div className="dashboard-widget" style={{ background: '#ffffff', borderRadius: '16px', border: '1px solid #E2E8F4', padding: '1.5rem', boxShadow: '0 2px 8px rgba(11,30,61,0.05)' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem' }}>
            <div>
              <h3 style={{ fontFamily: 'Outfit, sans-serif', fontSize: '1.15rem', fontWeight: 700, color: '#0B1E3D', margin: 0, display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <PieChart size={18} color="#00C8C8" /> Content Distribution Breakdown
              </h3>
              <p style={{ fontSize: '0.8rem', color: '#6B7A95', margin: 0 }}>Media and research types across portal</p>
            </div>
          </div>
          {mediaBreakdown.length === 0 ? (
            <div style={{ height: '280px', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#94A3B8', fontSize: '0.875rem' }}>
              {loading ? 'Loading chart data...' : 'No content records available yet.'}
            </div>
          ) : (
            <div ref={pieChartRef} style={{ width: '100%', height: '280px' }} />
          )}
        </div>
      </div>

      {/* 2-Column Main Grid: Quick Actions & Recent Activity */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: '1.5rem' }}>
        {/* Quick Actions Panel */}
        <div className="dashboard-widget" style={{ background: '#ffffff', borderRadius: '16px', border: '1px solid #E2E8F4', padding: '1.5rem', boxShadow: '0 2px 8px rgba(11,30,61,0.05)' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.25rem' }}>
            <div>
              <h3 style={{ fontFamily: 'Outfit, sans-serif', fontSize: '1.15rem', fontWeight: 700, color: '#0B1E3D', margin: 0 }}>
                Content Management
              </h3>
              <p style={{ fontSize: '0.8rem', color: '#6B7A95', margin: 0 }}>Create or update website sections</p>
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: '1rem' }}>
            {quickActions.map((action, i) => {
              const ActionIcon = action.icon;
              return (
                <div
                  key={i}
                  onClick={() => navigate(action.link)}
                  style={{
                    padding: '1rem',
                    borderRadius: '12px',
                    border: '1px solid #E2E8F4',
                    background: '#F9FBFF',
                    cursor: 'pointer',
                    transition: 'all 0.2s ease',
                  }}
                  onMouseEnter={(e) => {
                    e.currentTarget.style.borderColor = '#00C8C8';
                    e.currentTarget.style.background = '#ffffff';
                    e.currentTarget.style.boxShadow = '0 4px 12px rgba(0,200,200,0.12)';
                  }}
                  onMouseLeave={(e) => {
                    e.currentTarget.style.borderColor = '#E2E8F4';
                    e.currentTarget.style.background = '#F9FBFF';
                    e.currentTarget.style.boxShadow = 'none';
                  }}
                >
                  <div style={{ width: '36px', height: '36px', borderRadius: '8px', background: 'rgba(11,30,61,0.08)', display: 'flex', alignItems: 'center', justifyContent: 'center', marginBottom: '0.75rem', color: '#0B1E3D' }}>
                    <ActionIcon size={20} />
                  </div>
                  <div style={{ fontSize: '0.85rem', fontWeight: 700, color: '#0B1E3D' }}>{action.name}</div>
                  <div style={{ fontSize: '0.725rem', color: '#6B7A95', marginTop: '0.2rem', lineHeight: 1.3 }}>{action.desc}</div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Recent Audit & Activity Log */}
        <div className="dashboard-widget" style={{ background: '#ffffff', borderRadius: '16px', border: '1px solid #E2E8F4', padding: '1.5rem', boxShadow: '0 2px 8px rgba(11,30,61,0.05)' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.25rem' }}>
            <div>
              <h3 style={{ fontFamily: 'Outfit, sans-serif', fontSize: '1.15rem', fontWeight: 700, color: '#0B1E3D', margin: 0 }}>
                Recent Platform Activity
              </h3>
              <p style={{ fontSize: '0.8rem', color: '#6B7A95', margin: 0 }}>
                {isSuperAdmin ? 'Live audit trail & security events' : 'Latest content submissions and updates'}
              </p>
            </div>
            {isSuperAdmin && (
              <button
                onClick={() => navigate(`${OBFUSCATED_ADMIN_PATH}/audit`)}
                className="btn-ghost"
                style={{ fontSize: '0.75rem', padding: '0.35rem 0.75rem', display: 'flex', alignItems: 'center', gap: '0.3rem', cursor: 'pointer' }}
              >
                View All Log <ArrowUpRight size={13} />
              </button>
            )}
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
            {loading ? (
              <div style={{ padding: '2rem', textAlign: 'center', color: '#6B7A95', fontSize: '0.85rem' }}>
                Loading recent activity...
              </div>
            ) : recentActivities.length === 0 ? (
              <div style={{ padding: '2rem', textAlign: 'center', color: '#6B7A95', fontSize: '0.85rem' }}>
                No recent activity recorded yet.
              </div>
            ) : (
              recentActivities.map((act) => (
                <div
                  key={act.id}
                  onClick={() => navigate(act.link)}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    padding: '0.75rem 1rem',
                    borderRadius: '10px',
                    background: '#F8FAFC',
                    border: '1px solid #E8ECF2',
                    cursor: 'pointer',
                    transition: 'all 0.2s ease',
                  }}
                  onMouseEnter={(e) => {
                    e.currentTarget.style.background = '#ffffff';
                    e.currentTarget.style.borderColor = '#00C8C8';
                  }}
                  onMouseLeave={(e) => {
                    e.currentTarget.style.background = '#F8FAFC';
                    e.currentTarget.style.borderColor = '#E8ECF2';
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', overflow: 'hidden' }}>
                    <div style={{ width: '8px', height: '8px', borderRadius: '50%', background: '#00C8C8', flexShrink: 0 }} />
                    <div style={{ overflow: 'hidden' }}>
                      <div style={{ fontSize: '0.825rem', fontWeight: 700, color: '#0B1E3D', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                        {act.title}
                      </div>
                      <div style={{ fontSize: '0.7rem', color: '#6B7A95', display: 'flex', gap: '0.5rem', marginTop: '0.1rem' }}>
                        <span>{act.category}</span>
                        <span>•</span>
                        <span>{act.user}</span>
                        <span>•</span>
                        <span><Clock size={10} style={{ display: 'inline', marginRight: '2px' }} />{act.time}</span>
                      </div>
                    </div>
                  </div>
                  <span
                    style={{
                      fontSize: '0.65rem',
                      fontWeight: 700,
                      textTransform: 'uppercase',
                      padding: '0.2rem 0.5rem',
                      borderRadius: '999px',
                      background: act.status === 'published' || act.status === 'logged' ? 'rgba(0,200,200,0.12)' : 'rgba(232,197,71,0.2)',
                      color: act.status === 'published' || act.status === 'logged' ? '#48b302' : '#B58D00',
                      flexShrink: 0,
                    }}
                  >
                    {act.status}
                  </span>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
