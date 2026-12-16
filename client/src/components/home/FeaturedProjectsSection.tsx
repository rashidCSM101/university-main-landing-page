import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { FolderKanban, MapPin, ArrowRight } from 'lucide-react';
import { fetchProjects } from '../../services/api';

gsap.registerPlugin(ScrollTrigger);

interface FeaturedProject {
  id: string;
  slug: string;
  title: string;
  region: string;
  funder_name: string;
  status: string;
  start_date: string;
  thumbnail: string;
}

const fallbackProjects: FeaturedProject[] = [
  {
    id: '1',
    slug: '1',
    title: 'Indus Basin Monsoon Extreme Precipitation & Flood Attribution',
    region: 'Indus River Basin, Pakistan',
    funder_name: 'Asian Development Bank (ADB) & EU',
    status: 'active',
    start_date: 'Jan 2025',
    thumbnail:
      'https://images.unsplash.com/photo-1541339907198-e08756dedf3f?auto=format&fit=crop&w=800&q=80',
  },
  {
    id: '2',
    slug: '2',
    title: 'Hindu Kush Himalaya Glacial Retreat & GLOF Risk Mapping',
    region: 'Gilgit-Baltistan & Khyber Pakhtunkhwa',
    funder_name: 'World Climate Research Programme (WCRP)',
    status: 'active',
    start_date: 'Jun 2024',
    thumbnail:
      'https://images.unsplash.com/photo-1464822759023-fed622ff2c3b?auto=format&fit=crop&w=800&q=80',
  },
  {
    id: '3',
    slug: '3',
    title: 'Urban Heatwave Vulnerability & Wet-Bulb Stress Index in Sindh',
    region: 'Karachi, Hyderabad & Larkana Division',
    funder_name: 'National Disaster Management Authority (NDMA)',
    status: 'completed',
    start_date: 'Mar 2024',
    thumbnail:
      'https://images.unsplash.com/photo-1504386106331-3e4e71712b38?auto=format&fit=crop&w=800&q=80',
  },
];

export const FeaturedProjectsSection = () => {
  const sectionRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const imagesRef = useRef<HTMLDivElement>(null);

  const [projects, setProjects] = useState<FeaturedProject[]>(fallbackProjects);

  useEffect(() => {
    fetchProjects()
      .then((data) => {
        if (Array.isArray(data) && data.length > 0) {
          const mapped: FeaturedProject[] = data.slice(0, 3).map((item: any, idx: number) => ({
            id: item.id?.toString() || String(idx + 1),
            slug: item.slug || item.id?.toString() || String(idx + 1),
            title: item.title || 'WENCLIMS Climate Research Initiative',
            region: item.region || 'South Asia & Indus Basin',
            funder_name: item.funder_name || 'International Climate Partner',
            status: (item.status || 'active').toLowerCase(),
            start_date: item.start_date || '2025',
            thumbnail:
              item.thumbnail ||
              item.cover_image ||
              fallbackProjects[idx % fallbackProjects.length].thumbnail,
          }));
          setProjects(mapped);
        }
      })
      .catch(() => {
        setProjects(fallbackProjects);
      });
  }, []);

  useEffect(() => {
    if (!sectionRef.current) return;
    const ctx = gsap.context(() => {
      gsap.from(contentRef.current?.children || [], {
        x: -40,
        opacity: 0,
        duration: 0.75,
        stagger: 0.12,
        ease: 'power2.out',
        scrollTrigger: {
          trigger: sectionRef.current,
          start: 'top 75%',
          toggleActions: 'play none none reverse',
        },
      });

      gsap.from('.project-showcase-card', {
        y: 40,
        scale: 0.96,
        duration: 0.75,
        stagger: 0.15,
        ease: 'power2.out',
        scrollTrigger: {
          trigger: imagesRef.current,
          start: 'top 85%',
          toggleActions: 'play none none reverse',
        },
      });

      gsap.utils.toArray('.project-showcase-card').forEach((card: any) => {
        const img = card.querySelector('img');
        if (img) {
          gsap.to(img, {
            yPercent: -8,
            ease: 'none',
            scrollTrigger: {
              trigger: card,
              start: 'top bottom',
              end: 'bottom top',
              scrub: true,
            },
          });
        }
      });
    }, sectionRef);

    return () => ctx.revert();
  }, [projects]);

  const featuredLead = projects[0] || fallbackProjects[0];
  const secondaryProjects = projects.slice(1, 3);

  const formatDateBadge = (dateStr: string) => {
    const parts = (dateStr || '2025').trim().split(/\s+/);
    if (parts.length >= 2) {
      return { top: parts[0], bottom: parts[1].replace(',', '') };
    }
    return { top: 'WCS', bottom: parts[0] };
  };

  return (
    <section ref={sectionRef} className="section-padding bg-white overflow-hidden">
      <div className="container-custom">
        <div className="grid lg:grid-cols-2 gap-12 items-center">
          {/* Content Column */}
          <div ref={contentRef}>
            <div className="flex items-center space-x-3 mb-4">
              <div className="decorative-line"></div>
              <span className="text-primary font-semibold uppercase tracking-wider text-sm">
                Featured Research Initiatives
              </span>
            </div>

            <h2 className="section-title mb-6">
              Active &amp;{' '}
              <span className="text-primary">Featured Projects</span>
            </h2>

            <p className="text-gray-600 text-lg mb-8">
              Explore our flagship climate attribution, glacial risk mapping, and extreme weather
              resilience projects delivered in partnership with international institutions across
              South Asia.
            </p>

            {/* Featured Projects List */}
            <div className="space-y-4 mb-8">
              {projects.map((project) => {
                const badge = formatDateBadge(project.start_date);
                return (
                  <Link
                    key={project.id}
                    to={`/projects/${project.slug}`}
                    className="group flex items-center space-x-4 p-4 rounded-xl hover:bg-gray-50 border border-transparent hover:border-gray-100 transition-all"
                  >
                    <div className="w-16 h-16 bg-primary/10 rounded-lg flex flex-col items-center justify-center flex-shrink-0 group-hover:bg-primary transition-colors">
                      <span className="text-[11px] font-semibold uppercase text-primary group-hover:text-white">
                        {badge.top}
                      </span>
                      <span className="text-sm font-bold text-primary group-hover:text-white">
                        {badge.bottom}
                      </span>
                    </div>
                    <div className="flex-1 min-w-0">
                      <h3 className="font-semibold text-gray-900 group-hover:text-primary transition-colors line-clamp-1">
                        {project.title}
                      </h3>
                      <div className="flex items-center space-x-2 text-sm text-gray-500 mt-0.5">
                        <MapPin className="w-4 h-4 flex-shrink-0" />
                        <span className="truncate">{project.region}</span>
                      </div>
                    </div>
                    <ArrowRight className="w-5 h-5 text-gray-400 flex-shrink-0 group-hover:text-primary group-hover:translate-x-1 transition-all" />
                  </Link>
                );
              })}
            </div>

            <Link to="/projects" className="btn-primary group inline-flex items-center">
              <FolderKanban className="w-5 h-5 mr-2" />
              <span>Explore All Projects</span>
            </Link>
          </div>

          {/* Visual Showcase Grid */}
          <div ref={imagesRef} className="relative grid grid-cols-2 gap-4">
            {/* Lead Project Card */}
            <Link
              to={`/projects/${featuredLead.slug}`}
              className="project-showcase-card group col-span-2 relative overflow-hidden rounded-2xl h-64 block"
            >
              <img
                src={featuredLead.thumbnail}
                alt={featuredLead.title}
                loading="lazy"
                width={800}
                height={533}
                className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/30 to-transparent"></div>
              <div className="absolute bottom-4 left-4 right-4 text-white">
                <p className="text-xs uppercase tracking-wider text-teal-300 font-semibold mb-1">
                  {featuredLead.region}
                </p>
                <h3 className="font-semibold text-base leading-snug line-clamp-2">
                  {featuredLead.title}
                </h3>
              </div>
            </Link>

            {/* Secondary Project Cards */}
            {secondaryProjects.map((project) => (
              <Link
                key={project.id}
                to={`/projects/${project.slug}`}
                className="project-showcase-card group relative overflow-hidden rounded-2xl h-48 block"
              >
                <img
                  src={project.thumbnail}
                  alt={project.title}
                  loading="lazy"
                  width={800}
                  height={533}
                  className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/30 to-transparent"></div>
                <div className="absolute bottom-4 left-4 right-4 text-white">
                  <p className="text-[11px] uppercase tracking-wider text-teal-300 font-semibold mb-0.5 truncate">
                    {project.region}
                  </p>
                  <h3 className="text-sm font-semibold leading-snug line-clamp-2">
                    {project.title}
                  </h3>
                </div>
              </Link>
            ))}

            {/* Decorative Elements */}
            <div className="absolute -top-8 -right-8 w-32 h-32 bg-primary/10 rounded-full -z-10"></div>
            <div className="absolute -bottom-8 -left-8 w-24 h-24 bg-accent-gold/20 rounded-full -z-10"></div>
          </div>
        </div>
      </div>
    </section>
  );
};

export default FeaturedProjectsSection;
