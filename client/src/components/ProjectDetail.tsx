import { useEffect, useState } from 'react';
import { useParams, Link } from 'react-router-dom';
import { Helmet } from 'react-helmet-async';
import { fetchProjectBySlug } from '../services/api';
import { sanitizeHttpUrl } from '../utils/url';
import { NotFound } from './shared/NotFound';
import {
  ArrowLeft,
  Calendar,
  Globe2,
  Building2,
  CheckCircle2,
  FileText,
  Download,
  ShieldCheck,
  Layers,
  ArrowRight,
} from 'lucide-react';

import heroBgFallback from '../../assets/images/1.webp?url';

export interface ProjectDetailData {
  id: string;
  title: string;
  funder_name: string;
  funder_code: string;
  region: string;
  status: 'active' | 'completed' | 'upcoming';
  start_date: string;
  end_date: string;
  leadInstitution: string;
  overview: string;
  problemStatement: string;
  objectives: string[];
  dataStreams: string[];
  outcomes: string[];
  thumbnail: string;
  pdf_url?: string;
}

const projectsDatabase: Record<string, ProjectDetailData> = {
  '1': {
    id: '1',
    title: 'Indus Basin Monsoon Extreme Precipitation & Flood Attribution',
    funder_name: 'Asian Development Bank (ADB) & European Union (EU)',
    funder_code: 'ADB-EU-2025',
    region: 'Indus River Basin, Pakistan',
    status: 'active',
    start_date: 'Jan 2025',
    end_date: 'Dec 2027',
    leadInstitution: 'WenClims Atmospheric Modeling Team & PMD',
    overview: 'This flagship 3-year research initiative combines state-of-the-art climate attribution science with high-resolution hydrological modeling across upper and lower Indus catchments. By analyzing 40+ years of ERA5 reanalysis and high-resolution WRF atmospheric simulations, the project isolates human-induced climate warming from natural monsoon variability.',
    problemStatement: 'The Indus Basin experiences severe monsoon extreme rainfall events causing catastrophic flooding and socioeconomic dislocation. Decision-makers require rapid, peer-reviewed attribution evidence to justify climate adaptation investments and loss-and-damage funding.',
    objectives: [
      'Evaluate greenhouse gas forcing contribution to 5-day extreme convective monsoon precipitation events.',
      'Produce 10m-resolution flood hazard maps and early warning risk indicators for vulnerable riverine districts.',
      'Formulate actionable policy briefs for provincial disaster management authorities (PDMA Sindh & Punjab).',
      'Train 50+ local atmospheric scientists in extreme event attribution methodology.',
    ],
    dataStreams: [
      'ERA5 Reanalysis Data (1979 – Present)',
      'High-Resolution WRF Atmospheric Modeling (3km Grid)',
      'NASA TERRA & AQUA MODIS Satellite Hydrological Products',
      'Indus River System Authority (IRSA) Daily Discharge Telemetry',
    ],
    outcomes: [
      'Interactive Indus Basin Flood Hazard & Attribution Web Portal.',
      'Peer-reviewed research paper submitted to Nature Climate Change.',
      'Policy Roadmap for Disaster Resilient Infrastructure in Sindh.',
    ],
    thumbnail: 'https://images.unsplash.com/photo-1541339907198-e08756dedf3f?auto=format&fit=crop&w=1200&q=80',
  },
  '2': {
    id: '2',
    title: 'Hindu Kush Himalaya Glacial Retreat & GLOF Risk Mapping',
    funder_name: 'World Climate Research Programme (WCRP)',
    funder_code: 'WCRP-HKH-04',
    region: 'Gilgit-Baltistan & Khyber Pakhtunkhwa',
    status: 'active',
    start_date: 'Jun 2024',
    end_date: 'May 2027',
    leadInstitution: 'WenClims Cryosphere Unit & ICIMOD',
    overview: 'Deploying high-resolution satellite remote sensing to track glacial mass balance and monitor over 3,000 glacial lakes across Pakistan’s northern mountain ranges. The project models potential Glacial Lake Outburst Flood (GLOF) outburst hydrographs to safeguard downstream mountain communities.',
    problemStatement: 'Rapid thermal warming in the Hindu Kush Himalaya has accelerated glacial melt, expanding dangerous moraine-dammed lakes that threaten mountain infrastructure, bridges, and villages with sudden GLOF events.',
    objectives: [
      'Map multi-decadal retreat rates for 500+ key glaciers in Hunza, Gilgit, and Swat valleys.',
      'Develop real-time hydrograph outburst simulation tools for 30 high-risk glacial lakes.',
      'Establish community-level early warning notification networks in mountain valleys.',
    ],
    dataStreams: [
      'Sentinel-2 & Landsat-9 High-Resolution Satellite Imagery',
      'ICESat-2 Laser Altimetry Mass Balance Datasets',
      'Automated Weather Station (AWS) Telemetry in High-Altitude Valleys',
    ],
    outcomes: [
      'Glacial Lake Outburst Risk Inventory & GIS Hazard Atlas.',
      'Early Warning Alert Telemetry system deployed in Hunza & Shigar valleys.',
    ],
    thumbnail: 'https://images.unsplash.com/photo-1464822759023-fed622ff2c3b?auto=format&fit=crop&w=1200&q=80',
  },
  '3': {
    id: '3',
    title: 'Urban Heatwave Vulnerability & Wet-Bulb Stress Index in Sindh',
    funder_name: 'National Disaster Management Authority (NDMA)',
    funder_code: 'NDMA-HEAT-2024',
    region: 'Karachi, Hyderabad & Larkana Division',
    status: 'completed',
    start_date: 'Mar 2024',
    end_date: 'Oct 2025',
    leadInstitution: 'WenClims Urban Climate & Health Lab',
    overview: 'Investigating pre-monsoon humid heatwaves in Sindh, establishing critical wet-bulb temperature thresholds (TW > 35°C) where human thermoregulation fails. The project created urban heat island maps for Karachi and Hyderabad to target cool-roof interventions.',
    problemStatement: 'Extreme summer heatwaves in southern Pakistan disproportionately impact outdoor laborers and urban informal settlements. Conventional air temperature metrics underrepresent severe humid heat stress.',
    objectives: [
      'Map urban microclimate temperature gradients across 18 municipal zones in Karachi.',
      'Evaluate wet-bulb globe temperature (WBGT) mortality risk thresholds.',
      'Design municipal Heat Action Plans with urban forestry and cooling center priorities.',
    ],
    dataStreams: [
      'ECOSTRESS Land Surface Temperature Satellite Data',
      'Urban Telemetry Sensor Network (25 Monitoring Stations)',
      'Hospital Heatstroke Admission Records & Demographic Datasets',
    ],
    outcomes: [
      'Karachi & Sindh Municipal Heat Action Plan 2025.',
      'Public Wet-Bulb Temperature Warning Dashboard.',
    ],
    thumbnail: 'https://images.unsplash.com/photo-1504386106331-3e4e71712b38?auto=format&fit=crop&w=1200&q=80',
  },
  '4': {
    id: '4',
    title: 'South Asian Renewable Energy Integration & Atmospheric Atlas',
    funder_name: 'ADB Clean Energy Transition Fund',
    funder_code: 'ADB-RE-2026',
    region: 'Balochistan & Southern Punjab Corridors',
    status: 'upcoming',
    start_date: 'Jan 2026',
    end_date: 'Dec 2028',
    leadInstitution: 'WenClims Renewable Telemetry Division',
    overview: 'Mapping multi-decadal solar irradiance and wind velocity variability across potential clean power corridors in Balochistan. Provides atmospheric data modeling to assess climate change impacts on solar PV degradation and wind turbine output.',
    problemStatement: 'Clean energy investments require high-precision, long-term atmospheric data to model renewable power generation reliability and grid stability under future climate scenarios.',
    objectives: [
      'Produce 1km-resolution solar GHI (Global Horizontal Irradiance) and wind atlas for Pakistan.',
      'Model climate warming impacts on solar panel temperature efficiency drops.',
      'Provide open API access to power grid planners and renewable energy developers.',
    ],
    dataStreams: [
      'ERA5 & MERRA-2 Solar Irradiance Reanalysis',
      'High-Altitude Wind Telemetry Anemometer Towers',
    ],
    outcomes: [
      'Open-Access South Asia Clean Energy Atmospheric GIS Atlas.',
    ],
    thumbnail: 'https://images.unsplash.com/photo-1509391365360-2e959784a276?auto=format&fit=crop&w=1200&q=80',
  },
};

// Aliases for map ISO codes (Pakistan)
projectsDatabase['pk-1'] = projectsDatabase['1'];
projectsDatabase['pk-2'] = projectsDatabase['2'];
projectsDatabase['pk-3'] = projectsDatabase['3'];
projectsDatabase['pk-4'] = projectsDatabase['4'];

// Regional & International Partner Projects linked from ProjectsMapChart
projectsDatabase['bd-1'] = {
  id: 'bd-1',
  title: 'Ganges-Brahmaputra Coastal Storm Surge Telemetry',
  funder_name: 'European Union Climate Action',
  funder_code: 'EU-BD-2024',
  region: 'Bay of Bengal & Ganges-Brahmaputra Delta, Bangladesh',
  status: 'active',
  start_date: 'Jan 2024',
  end_date: 'Dec 2026',
  leadInstitution: 'Bangladesh Meteorological Department (BMD) & WenClims',
  overview: 'High-resolution hydrodynamic modeling of tropical cyclone storm surges along the Bay of Bengal coastline to strengthen coastal early warning telemetry and deltaic flood resilience.',
  problemStatement: 'Intensifying Bay of Bengal cyclones combined with sea-level rise threaten low-lying mangrove and agricultural communities across the Ganges-Brahmaputra delta.',
  objectives: [
    'Coupled storm-surge and tidal hydrodynamic modeling for vulnerable coastal districts.',
    'Generate early warning coastal inundation maps for mangrove delta zones.',
    'Integrate real-time cyclone track ensembles with BMD emergency advisories.',
  ],
  dataStreams: [
    'ERA5 Wind & Mean Sea-Level Pressure Reanalysis',
    'Bay of Bengal Tide Gauge & Coastal Buoy Telemetry',
    'Sentinel-1 SAR Coastal Inundation Mapping',
  ],
  outcomes: [
    'Early warning coastal inundation maps for mangrove delta zones.',
    'Operational storm-surge forecasting guidance for coastal authorities.',
  ],
  thumbnail: 'https://images.unsplash.com/photo-1541339907198-e08756dedf3f?auto=format&fit=crop&w=1200&q=80',
};

projectsDatabase['bd-2'] = {
  id: 'bd-2',
  title: 'Sundarbans Salinity Intrusion & Agricultural Adaptation',
  funder_name: 'Global Environment Facility (GEF)',
  funder_code: 'GEF-BD-2023',
  region: 'Sundarbans Coastal Belt, Bangladesh',
  status: 'completed',
  start_date: 'Mar 2023',
  end_date: 'Oct 2025',
  leadInstitution: 'Bangladesh Meteorological Department (BMD) & WenClims',
  overview: 'Assessing sea-level rise and dry-season streamflow deficits on soil and surface-water salinity across the Sundarbans agricultural belt, supporting salt-tolerant crop adaptation.',
  problemStatement: 'Progressive saltwater intrusion degrades arable land and freshwater aquifers in coastal Bangladesh, reducing staple rice yields and threatening rural livelihoods.',
  objectives: [
    'Map seasonal soil and surface-water salinity gradients across coastal sub-districts.',
    'Evaluate agronomic performance of salt-tolerant rice cultivars under future climate scenarios.',
    'Deploy community-accessible salinity sensor networks and adaptation toolkits.',
  ],
  dataStreams: [
    'Coastal River Salinity & Conductivity Sensor Networks',
    'Landsat & Sentinel Multispectral Crop Stress Imagery',
    'CMIP6 Regional Sea-Level & Precipitation Projections',
  ],
  outcomes: [
    'Community adaptive farming toolkits and salinity sensor networks.',
    'Salinity vulnerability zoning atlas for coastal agriculture planners.',
  ],
  thumbnail: 'https://images.unsplash.com/photo-1500382017468-9049fed747ef?auto=format&fit=crop&w=1200&q=80',
};

projectsDatabase['np-1'] = {
  id: 'np-1',
  title: 'Transboundary Koshi & Gandaki River Basin Telemetry',
  funder_name: 'ICIMOD & Swiss Development Cooperation',
  funder_code: 'ICIMOD-NP-2025',
  region: 'Koshi & Gandaki Headwaters, Nepal',
  status: 'active',
  start_date: 'Jan 2025',
  end_date: 'Dec 2027',
  leadInstitution: 'ICIMOD, Department of Hydrology Nepal & WenClims',
  overview: 'Installing real-time streamflow gauges and precipitation telemetry across high Himalayan river headwaters to improve transboundary flash-flood forecasting across the Koshi and Gandaki basins.',
  problemStatement: 'Cloudburst events and rapid snowmelt in steep Himalayan catchments trigger destructive flash floods with short lead times for downstream settlements.',
  objectives: [
    'Expand high-altitude automated precipitation and river-stage monitoring.',
    'Develop cross-border flash-flood early warning communication protocols.',
    'Validate satellite rainfall estimates against mountain gauge observations.',
  ],
  dataStreams: [
    'High-Altitude Automated Weather & River Stage Telemetry',
    'GPM IMERG Satellite Precipitation Products',
    'WRF Convective-Permitting Himalayan Rainfall Ensembles',
  ],
  outcomes: [
    'Cross-border flash flood early warning communication protocol.',
    'Open-access transboundary hydrometeorological telemetry dashboard.',
  ],
  thumbnail: 'https://images.unsplash.com/photo-1464822759023-fed622ff2c3b?auto=format&fit=crop&w=1200&q=80',
};

projectsDatabase['lk-1'] = {
  id: 'lk-1',
  title: 'South Asian Coastal Ecosystem Risk & Coral Bleaching',
  funder_name: 'UN Environment Programme (UNEP)',
  funder_code: 'UNEP-LK-2024',
  region: 'Southern Indian Ocean & Sri Lanka Coast',
  status: 'active',
  start_date: 'Apr 2024',
  end_date: 'Dec 2026',
  leadInstitution: 'Department of Meteorology Sri Lanka & WenClims',
  overview: 'Monitoring sea-surface temperature anomalies and marine heatwave persistence across the southern Indian Ocean to deliver early coral bleaching alerts and coastal ecosystem risk guidance.',
  problemStatement: 'Accelerating Indian Ocean warming drives recurring marine heatwaves that trigger severe coral bleaching and disrupt coastal fisheries.',
  objectives: [
    'Track real-time Degree Heating Weeks (DHW) and marine heatwave anomalies.',
    'Produce seasonal marine heatwave outlooks for reef conservation agencies.',
    'Assess coastal ecosystem vulnerability under 1.5°C and 2°C warming pathways.',
  ],
  dataStreams: [
    'NOAA Coral Reef Watch & OISST Sea-Surface Temperature Telemetry',
    'Copernicus Marine Service Ocean Reanalysis',
    'Indian Ocean Dipole (IOD) & ENSO Teleconnection Indices',
  ],
  outcomes: [
    'Marine heatwave alert telemetry & coral reef protection atlas.',
    'Regional coastal marine climate advisory framework.',
  ],
  thumbnail: 'https://images.unsplash.com/photo-1507525428034-b723cf961d3e?auto=format&fit=crop&w=1200&q=80',
};

projectsDatabase['de-1'] = {
  id: 'de-1',
  title: 'German-Pakistan Atmospheric Physics & Supercomputing Exchange',
  funder_name: 'German Academic Exchange Service (DAAD) & DFG',
  funder_code: 'DAAD-DFG-2024',
  region: 'Potsdam, Germany & Islamabad, Pakistan',
  status: 'active',
  start_date: 'Feb 2024',
  end_date: 'Dec 2027',
  leadInstitution: 'Potsdam Institute for Climate Impact Research (PIK) & WenClims',
  overview: 'Joint high-resolution Earth System Model (ESM) atmospheric simulations and visiting-scientist exchange advancing South Asian monsoon dynamics and climate impact attribution.',
  problemStatement: 'Coarse global climate models struggle to resolve complex Himalayan orography and convective monsoon extremes across South Asia.',
  objectives: [
    'Run convection-permitting regional climate ensembles on HPC infrastructure.',
    'Build automated scientific data pipelines between PIK and WenClims researchers.',
    'Support bilateral visiting scientist fellowships and joint peer-reviewed publications.',
  ],
  dataStreams: [
    'CMIP6 & HighResMIP Earth System Model Ensembles',
    'Convection-Permitting Regional Atmospheric Model Outputs',
    'ERA5 Multi-Level Atmospheric Reanalysis',
  ],
  outcomes: [
    'High-performance computing cluster data pipeline & visiting scientist program.',
    'Joint peer-reviewed studies on South Asian monsoon extremes.',
  ],
  thumbnail: 'https://images.unsplash.com/photo-1516321318423-f06f85e504b3?auto=format&fit=crop&w=1200&q=80',
};

projectsDatabase['gb-1'] = {
  id: 'gb-1',
  title: 'Rapid Extreme Event Attribution Science Protocol',
  funder_name: 'UK Foreign, Commonwealth & Development Office (FCDO)',
  funder_code: 'FCDO-WWA-2023',
  region: 'United Kingdom & South Asia',
  status: 'active',
  start_date: 'Sep 2023',
  end_date: 'Aug 2026',
  leadInstitution: 'UK Met Office, Imperial College London & WenClims',
  overview: 'Establishing rapid extreme event attribution workflows capable of quantifying anthropogenic climate fingerprints within days of major heatwaves and flood disasters across South Asia.',
  problemStatement: 'Policymakers and the public need timely, scientifically rigorous answers on the role of climate change immediately following high-impact weather disasters.',
  objectives: [
    'Operationalize WWA-aligned statistical and dynamical attribution protocols.',
    'Deliver rapid attribution studies within 7–14 days of major regional extremes.',
    'Translate attribution findings into accessible media and policy communication briefs.',
  ],
  dataStreams: [
    'Multi-Model CMIP6 & CORDEX South Asia Climate Ensembles',
    'Station Observational Records & Gridded Precipitation Datasets',
    'Non-Stationary Extreme Value (GEV) Statistical Attribution Pipelines',
  ],
  outcomes: [
    'Peer-reviewed rapid attribution studies and climate communication briefs.',
    'Regional rapid attribution capacity across South Asian climate institutes.',
  ],
  thumbnail: 'https://images.unsplash.com/photo-1532094349884-543bc11b234d?auto=format&fit=crop&w=1200&q=80',
};

projectsDatabase['us-1'] = {
  id: 'us-1',
  title: 'NASA Earth Observation Telemetry & MODIS Vegetation Health',
  funder_name: 'NASA SERVIR Global Initiative',
  funder_code: 'NASA-SERVIR-2024',
  region: 'United States & Indus River Basin',
  status: 'active',
  start_date: 'Jan 2024',
  end_date: 'Dec 2027',
  leadInstitution: 'NASA SERVIR, NOAA Earth System Research Lab & WenClims',
  overview: 'Ingesting NASA TERRA and AQUA satellite Earth observation streams to deliver near-real-time drought, vegetation health, and soil moisture telemetry across the Indus Basin.',
  problemStatement: 'Agricultural regions in South Asia face intensifying flash droughts and soil moisture deficits that require continuous satellite monitoring for timely irrigation and food-security planning.',
  objectives: [
    'Automate MODIS NDVI and SMAP soil-moisture ingestion for Indus sub-basins.',
    'Calibrate satellite drought severity indices against ground agricultural reports.',
    'Publish open-access vegetation health and drought risk telemetry feeds.',
  ],
  dataStreams: [
    'NASA TERRA & AQUA MODIS Vegetation Indices (NDVI / EVI)',
    'NASA SMAP Root-Zone Soil Moisture Telemetry',
    'NOAA Climate Prediction Center Precipitation Anomalies',
  ],
  outcomes: [
    'Daily satellite vegetation health index and drought risk telemetry API.',
    'Seasonal agricultural drought bulletins for provincial irrigation agencies.',
  ],
  thumbnail: 'https://images.unsplash.com/photo-1530587191325-3db32d826c18?auto=format&fit=crop&w=1200&q=80',
};

const normalizeApiProject = (data: any, fallbackId: string): ProjectDetailData => ({
  id: data.slug || data.id?.toString() || fallbackId,
  title: data.title,
  funder_name: data.funder_name || 'International Climate Partner',
  funder_code: data.funder_code || `WCS-PRJ-${String(data.id || fallbackId).substring(0, 6)}`,
  region: data.region || 'South Asia & Indus Basin',
  status: (['active', 'completed', 'upcoming'].includes(String(data.status || '').toLowerCase())
    ? String(data.status).toLowerCase()
    : 'active') as ProjectDetailData['status'],
  start_date: data.start_date || '2025',
  end_date: data.end_date || 'Present',
  leadInstitution: data.leadInstitution || data.lead_institution || 'WenClims Research Directorate',
  overview:
    data.overview ||
    data.description ||
    'Climate attribution, risk assessment, and resilience research initiative led by Weather and Climate Services (WenClims).',
  problemStatement:
    data.problemStatement ||
    data.problem_statement ||
    'Regional climate variability and extreme weather hazards require high-resolution observational and modeling evidence to guide adaptation policy.',
  objectives: Array.isArray(data.objectives) ? data.objectives : [],
  dataStreams: Array.isArray(data.dataStreams)
    ? data.dataStreams
    : Array.isArray(data.activities)
    ? data.activities
    : [],
  outcomes: Array.isArray(data.outcomes) ? data.outcomes : [],
  thumbnail: sanitizeHttpUrl(data.thumbnail || data.cover_image) || heroBgFallback,
  pdf_url: sanitizeHttpUrl(data.pdf_url) || undefined,
});

const ProjectDetail = () => {
  const { id } = useParams<{ id: string }>();
  const [project, setProject] = useState<ProjectDetailData | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    window.scrollTo(0, 0);
    setLoading(true);

    if (!id) {
      setProject(null);
      setLoading(false);
      return;
    }

    fetchProjectBySlug(id)
      .then((data) => {
        if (cancelled) return;
        if (data && data.title) {
          setProject(normalizeApiProject(data, id));
        } else if (projectsDatabase[id]) {
          setProject(projectsDatabase[id]);
        } else {
          setProject(null);
        }
      })
      .catch(() => {
        if (cancelled) return;
        if (projectsDatabase[id]) {
          setProject(projectsDatabase[id]);
        } else {
          setProject(null);
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [id]);

  if (loading) {
    return (
      <div className="min-h-screen bg-gray-900 flex items-center justify-center text-white">
        <div className="text-center space-y-4">
          <div className="w-12 h-12 border-4 border-[#00C8C8] border-t-transparent rounded-full animate-spin mx-auto" />
          <p className="text-sm font-semibold text-gray-300">Loading Project Details...</p>
        </div>
      </div>
    );
  }

  if (!project) {
    return <NotFound />;
  }

  return (
    <>
      <Helmet>
        <title>{`${project.title} | Climate Projects — WenClims`}</title>
        <meta name="description" content={project.overview} />
        <link rel="canonical" href={`https://wenclims.org/projects/${project.id}`} />
      </Helmet>

      <div className="min-h-screen bg-gray-50">
        {/* ═══ PROJECT HERO BANNER ═══ */}
        <section className="relative min-h-[55vh] flex flex-col justify-center overflow-hidden bg-gray-900 text-white pt-28 pb-16">
          {/* Background Image & Overlays */}
          <div className="absolute inset-0 w-full h-full">
            <img
              src={project.thumbnail || heroBgFallback}
              alt={project.title}
              className="w-full h-full object-cover object-center scale-105"
            />
            <div
              className="absolute inset-0"
              style={{
                background:
                  'linear-gradient(105deg, rgba(10,37,64,0.96) 0%, rgba(10,37,64,0.85) 45%, rgba(10,37,64,0.65) 100%)',
              }}
            />
            <div
              className="absolute inset-0"
              style={{
                background: 'linear-gradient(to top, rgba(5,20,40,0.98) 0%, transparent 80%)',
              }}
            />
          </div>

          <div className="relative z-10 w-full max-w-[68rem] mx-auto px-4 sm:px-6 lg:px-8">
            {/* Back Button */}
            <Link
              to="/projects"
              className="inline-flex items-center gap-2 text-white/70 hover:text-white transition-colors mb-6 group text-sm font-medium"
            >
              <ArrowLeft className="w-4 h-4 transition-transform group-hover:-translate-x-1" />
              <span>Back to Projects Catalog</span>
            </Link>

            {/* Funder Pill & Status */}
            <div className="flex flex-wrap items-center gap-3 mb-4">
              <span className="text-xs font-semibold uppercase tracking-wider px-3.5 py-1.5 rounded-full border border-[#00C8C8]/50 text-[#00C8C8] bg-[#00C8C8]/10">
                {project.funder_name}
              </span>
              <span
                className={`text-xs font-bold uppercase tracking-wider px-3.5 py-1 rounded-full border ${
                  project.status === 'active'
                    ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
                    : project.status === 'completed'
                    ? 'bg-blue-500/20 text-blue-300 border-blue-500/40'
                    : 'bg-amber-500/20 text-amber-300 border-amber-500/40'
                }`}
              >
                ● {project.status}
              </span>
            </div>

            {/* Main Title */}
            <h1 className="text-3xl md:text-4xl lg:text-5xl font-heading font-bold text-white mb-6 leading-tight max-w-4xl">
              {project.title}
            </h1>

            {/* Quick Metadata Bar */}
            <div className="flex flex-wrap items-center gap-6 text-sm text-white/80 pt-4 border-t border-white/15 max-w-3xl">
              <div className="flex items-center gap-2">
                <Globe2 className="w-4 h-4 text-[#00C8C8]" />
                <span>{project.region}</span>
              </div>
              <div className="flex items-center gap-2">
                <Calendar className="w-4 h-4 text-[#00C8C8]" />
                <span>{project.start_date} – {project.end_date}</span>
              </div>
              <div className="flex items-center gap-2">
                <FileText className="w-4 h-4 text-[#00C8C8]" />
                <span className="font-mono text-xs text-white/60">Code: {project.funder_code}</span>
              </div>
            </div>
          </div>
        </section>

        {/* ═══ MAIN CONTENT BODY (2-Column Grid) ═══ */}
        <section className="w-full max-w-[68rem] mx-auto px-4 sm:px-6 lg:px-8 py-16">
          <div className="grid lg:grid-cols-12 gap-12">
            {/* ── LEFT COLUMN: Full Research Details ── */}
            <div className="lg:col-span-8 space-y-12">
              {/* Executive Overview */}
              <div className="bg-white rounded-3xl p-8 border border-gray-100 shadow-sm space-y-4">
                <div className="inline-flex items-center gap-2 text-xs font-bold text-[#48b302] uppercase tracking-wider">
                  <FileText className="w-4 h-4" />
                  <span>Executive Overview</span>
                </div>
                <h2 className="text-2xl font-heading font-bold text-gray-900">Project Scope &amp; Summary</h2>
                <p className="text-gray-600 leading-relaxed text-base">{project.overview}</p>
              </div>

              {/* Problem Statement */}
              <div className="bg-white rounded-3xl p-8 border border-gray-100 shadow-sm space-y-4">
                <div className="inline-flex items-center gap-2 text-xs font-bold text-amber-600 uppercase tracking-wider">
                  <ShieldCheck className="w-4 h-4" />
                  <span>Regional Climate Impact</span>
                </div>
                <h2 className="text-2xl font-heading font-bold text-gray-900">Problem Statement &amp; Vulnerability</h2>
                <p className="text-gray-600 leading-relaxed text-base">{project.problemStatement}</p>
              </div>

              {/* Research Objectives */}
              {Array.isArray(project.objectives) && project.objectives.length > 0 && (
                <div className="bg-white rounded-3xl p-8 border border-gray-100 shadow-sm space-y-6">
                  <div className="inline-flex items-center gap-2 text-xs font-bold text-[#48b302] uppercase tracking-wider">
                    <CheckCircle2 className="w-4 h-4" />
                    <span>Core Research Objectives</span>
                  </div>
                  <h2 className="text-2xl font-heading font-bold text-gray-900">Deliverables &amp; Targets</h2>
                  <div className="space-y-4">
                    {project.objectives.map((obj, i) => (
                      <div key={i} className="flex items-start gap-3.5 p-4 rounded-2xl bg-gray-50 border border-gray-100">
                        <div className="w-7 h-7 rounded-xl bg-[#48b302]/10 text-[#48b302] flex items-center justify-center font-bold text-xs flex-shrink-0 mt-0.5">
                          0{i + 1}
                        </div>
                        <p className="text-gray-700 text-sm font-medium leading-relaxed">{obj}</p>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Data Streams & Methodology */}
              {Array.isArray(project.dataStreams) && project.dataStreams.length > 0 && (
                <div className="bg-white rounded-3xl p-8 border border-gray-100 shadow-sm space-y-6">
                  <div className="inline-flex items-center gap-2 text-xs font-bold text-indigo-600 uppercase tracking-wider">
                    <Layers className="w-4 h-4" />
                    <span>Atmospheric Telemetry</span>
                  </div>
                  <h2 className="text-2xl font-heading font-bold text-gray-900">Data Streams &amp; Observation Inputs</h2>
                  <div className="grid sm:grid-cols-2 gap-4">
                    {project.dataStreams.map((stream, i) => (
                      <div key={i} className="flex items-center gap-3 p-4 rounded-2xl bg-indigo-50/50 border border-indigo-100/60 text-indigo-950 font-medium text-xs">
                        <CheckCircle2 className="w-4 h-4 text-indigo-600 flex-shrink-0" />
                        <span>{stream}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* ── RIGHT COLUMN: Metadata & Collaboration Card ── */}
            <div className="lg:col-span-4 space-y-6">
              {/* Partner & Metadata Card */}
              <div className="bg-white rounded-3xl p-6 border border-gray-200/80 shadow-md space-y-6 sticky top-28">
                <div className="pb-4 border-b border-gray-100">
                  <span className="text-xs font-bold text-gray-400 uppercase tracking-wider block mb-1">
                    Lead Research Institution
                  </span>
                  <div className="flex items-center gap-2 text-gray-900 font-bold text-sm">
                    <Building2 className="w-4 h-4 text-[#48b302]" />
                    <span>{project.leadInstitution}</span>
                  </div>
                </div>

                <div className="space-y-3 text-xs text-gray-600">
                  <div className="flex justify-between py-2 border-b border-gray-100">
                    <span className="text-gray-400">Funding Agency</span>
                    <span className="font-bold text-gray-900">{project.funder_name}</span>
                  </div>
                  <div className="flex justify-between py-2 border-b border-gray-100">
                    <span className="text-gray-400">Grant Identifier</span>
                    <span className="font-mono font-bold text-gray-900">{project.funder_code}</span>
                  </div>
                  <div className="flex justify-between py-2 border-b border-gray-100">
                    <span className="text-gray-400">Project Status</span>
                    <span className="font-bold capitalize text-emerald-600">{project.status}</span>
                  </div>
                  <div className="flex justify-between py-2 border-b border-gray-100">
                    <span className="text-gray-400">Duration</span>
                    <span className="font-bold text-gray-900">{project.start_date} – {project.end_date}</span>
                  </div>
                </div>

                {/* Call to Action Buttons */}
                <div className="space-y-3 pt-2">
                  <Link
                    to="/contact"
                    className="w-full flex items-center justify-center gap-2 py-3 px-5 bg-[#48b302] text-white font-bold rounded-xl hover:bg-teal-700 transition-colors text-sm shadow-md"
                  >
                    <span>Request Collaboration</span>
                    <ArrowRight className="w-4 h-4" />
                  </Link>
                  {project.pdf_url ? (
                    <a
                      href={project.pdf_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="w-full flex items-center justify-center gap-2 py-3 px-5 bg-gray-100 text-gray-800 font-semibold rounded-xl hover:bg-gray-200 transition-colors text-xs"
                    >
                      <Download className="w-4 h-4 text-gray-600" />
                      <span>Download Policy Brief (PDF)</span>
                    </a>
                  ) : (
                    <Link
                      to="/contact"
                      className="w-full flex items-center justify-center gap-2 py-3 px-5 bg-gray-100 text-gray-800 font-semibold rounded-xl hover:bg-gray-200 transition-colors text-xs"
                    >
                      <FileText className="w-4 h-4 text-gray-600" />
                      <span>Request Policy Brief</span>
                    </Link>
                  )}
                </div>
              </div>
            </div>
          </div>
        </section>
      </div>
    </>
  );
};

export default ProjectDetail;
