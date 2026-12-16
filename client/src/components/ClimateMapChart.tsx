import { useEffect, useRef, useState } from 'react';
import * as am5 from '@amcharts/amcharts5';
import * as am5map from '@amcharts/amcharts5/map';
import am5geodata_worldLow from '@amcharts/amcharts5-geodata/worldLow';
import am5themes_Animated from '@amcharts/amcharts5/themes/Animated';
import { FolderGit2, CheckCircle2 } from 'lucide-react';

interface CountryProject {
  title: string;
  sector: string;
  status: string;
}

interface Hotspot {
  id: string;
  title: string;
  country: string;
  latitude: number;
  longitude: number;
  category: string;
  color: number;
  description: string;
  projectCount: number;
  projects: CountryProject[];
}

const climateHotspots: Hotspot[] = [
  {
    id: 'pk-hotspot',
    title: 'Indus Basin & HKH Cryosphere',
    country: 'Pakistan',
    latitude: 30.3753,
    longitude: 69.3451,
    category: 'Flood & GLOF Risk',
    color: 0x48b302,
    description: 'Monsoon convective extreme rainfall attribution, Indus flood modeling, and HKH glacial retreat monitoring.',
    projectCount: 5,
    projects: [
      { title: 'Indus Monsoon Extreme Rainfall Attribution', sector: 'Atmospheric Physics', status: 'Active' },
      { title: 'Hindu Kush Himalaya Glacial Lake Flood (GLOF) Alert System', sector: 'Cryosphere', status: 'Active' },
      { title: 'Thar & Sindh Urban Wet-Bulb Heat Telemetry', sector: 'Thermal Risk', status: 'Active' },
      { title: 'National Climate Vulnerability Assessment for NDMA', sector: 'Policy Governance', status: 'Active' },
      { title: 'Balochistan Solar Radiation & Clean Energy Mapping', sector: 'Renewable Energy', status: 'Active' },
    ],
  },
  {
    id: 'in-hotspot',
    title: 'Ganges Basin & Northern Plains',
    country: 'India',
    latitude: 22.5726,
    longitude: 88.3639,
    category: 'Hydro-Meteorology',
    color: 0x2563eb,
    description: 'Ganges river basin flood reanalysis, agricultural drought modeling, and urban heat island telemetry.',
    projectCount: 4,
    projects: [
      { title: 'Ganges River Basin Hydro-meteorological Flood Reanalysis', sector: 'Hydrology', status: 'Active' },
      { title: 'Bay of Bengal Cyclonic Storm Surge Telemetry', sector: 'Coastal Risk', status: 'Active' },
      { title: 'North-Western Agricultural Drought & Moisture Mapping', sector: 'Agri-Climate', status: 'Active' },
      { title: 'Urban Heat Island & Thermal Comfort Telemetry', sector: 'Urban Heat', status: 'Active' },
    ],
  },
  {
    id: 'bd-hotspot',
    title: 'Meghna Delta & Coastal Bay',
    country: 'Bangladesh',
    latitude: 23.685,
    longitude: 90.3563,
    category: 'Coastal Resilience',
    color: 0x7c3aed,
    description: 'Brahmaputra delta coastal erosion, cyclone inundation risk, and mangrove climate adaptation.',
    projectCount: 4,
    projects: [
      { title: 'Meghna & Brahmaputra Delta Coastal Erosion Telemetry', sector: 'Coastal Engineering', status: 'Active' },
      { title: 'Cyclonic Windfield Risk & Inundation Mapping', sector: 'Disaster Risk', status: 'Active' },
      { title: 'Sundarbans Mangrove Climate Resilience Assessment', sector: 'Ecosystems', status: 'Active' },
      { title: 'Salinity Intrusion Telemetry in Coastal Aquifers', sector: 'Water Security', status: 'Active' },
    ],
  },
  {
    id: 'np-hotspot',
    title: 'Himalayan High Altitude',
    country: 'Nepal',
    latitude: 28.3949,
    longitude: 84.124,
    category: 'Glacial & Mountain Risk',
    color: 0xd97706,
    description: 'High-altitude hydro-meteorological stations, Imja glacial lake hazard mapping, and orographic precipitation.',
    projectCount: 3,
    projects: [
      { title: 'Imja Glacial Lake Outburst Flood (GLOF) Modeling', sector: 'Glaciology', status: 'Active' },
      { title: 'Trans-Himalayan WRF Orographic Precipitation Dynamics', sector: 'Meteorology', status: 'Active' },
      { title: 'High-Altitude Hydro-Meteorological Station Telemetry', sector: 'Sensors', status: 'Active' },
    ],
  },
  {
    id: 'lk-hotspot',
    title: 'Indian Ocean Coastal Zone',
    country: 'Sri Lanka & Maldives',
    latitude: 7.8731,
    longitude: 80.7718,
    category: 'Marine & Ocean Risk',
    color: 0x059669,
    description: 'South-west monsoon wave dynamics, island sea level rise risk assessment, and coral reef thermal telemetry.',
    projectCount: 3,
    projects: [
      { title: 'South-West Monsoon Coastal Wave Dynamics Modeling', sector: 'Oceanography', status: 'Active' },
      { title: 'Atoll Sea Level Rise Risk Assessment & Coral Protection', sector: 'Marine Science', status: 'Active' },
      { title: 'Tropical Cyclonic Rainfall Attribution & Forecasting', sector: 'Attribution', status: 'Active' },
    ],
  },
];

export const ClimateMapChart = () => {
  const mapChartDivRef = useRef<HTMLDivElement>(null);

  const [hoveredHotspot, setHoveredHotspot] = useState<Hotspot | null>(null);
  const [tooltipPos, setTooltipPos] = useState<{ x: number; y: number } | null>(null);

  useEffect(() => {
    const containerEl = mapChartDivRef.current;
    if (!containerEl) return;

    const root = am5.Root.new(containerEl);
    root._logo?.dispose();
    root.setThemes([am5themes_Animated.new(root)]);

    const chart = root.container.children.push(
      am5map.MapChart.new(root, {
        panX: 'rotateX',
        panY: 'rotateY',
        projection: am5map.geoOrthographic(),
        homeGeoPoint: { latitude: 25, longitude: 78 },
      })
    );

    // Light ocean sphere with no outer stroke/border
    const backgroundSeries = chart.series.push(am5map.MapPolygonSeries.new(root, {}));
    backgroundSeries.mapPolygons.template.setAll({
      fill: am5.color(0xeef6fb),
      fillOpacity: 1,
      strokeOpacity: 0,
    });
    backgroundSeries.data.push({
      geometry: am5map.getGeoRectangle(90, 180, -90, -180),
    });

    // Continuous 3D Auto-Rotation Loop — pauses on hover or drag
    let rotationAnimation: ReturnType<typeof chart.animate> | null = null;
    let isHovered = false;
    let isDragging = false;

    const stopAutoRotation = () => {
      if (rotationAnimation) {
        rotationAnimation.stop();
        rotationAnimation = null;
      }
    };

    const startAutoRotation = () => {
      if (isHovered || isDragging) return;
      stopAutoRotation();
      rotationAnimation = chart.animate({
        key: 'rotationX',
        from: chart.get('rotationX', 0),
        to: chart.get('rotationX', 0) + 360,
        duration: 40000,
        loops: Infinity,
        easing: am5.ease.linear,
      });
    };
    startAutoRotation();

    const handleMouseEnter = () => {
      isHovered = true;
      stopAutoRotation();
    };
    const handleMouseLeave = () => {
      isHovered = false;
      setHoveredHotspot(null);
      startAutoRotation();
    };

    containerEl.addEventListener('mouseenter', handleMouseEnter);
    containerEl.addEventListener('mouseleave', handleMouseLeave);

    chart.chartContainer.events.on('pointerdown', () => {
      isDragging = true;
      stopAutoRotation();
    });
    chart.chartContainer.events.on('globalpointerup', () => {
      isDragging = false;
      startAutoRotation();
    });

    chart.chartContainer.events.on('globalpointermove', (ev) => {
      if (ev.point) {
        setTooltipPos({ x: ev.point.x, y: ev.point.y });
      } else if (ev.originalEvent) {
        const bounds = containerEl.getBoundingClientRect();
        setTooltipPos({
          x: ev.originalEvent.clientX - bounds.left,
          y: ev.originalEvent.clientY - bounds.top,
        });
      }
    });

    const polygonSeries = chart.series.push(
      am5map.MapPolygonSeries.new(root, {
        geoJSON: am5geodata_worldLow,
        exclude: ['AQ'],
      })
    );

    polygonSeries.mapPolygons.template.setAll({
      fill: am5.color(0xd9e6f2),
      stroke: am5.color(0xffffff),
      strokeWidth: 0.9,
      interactive: true,
    });

    polygonSeries.mapPolygons.template.states.create('hover', {
      fill: am5.color(0x48b302),
      fillOpacity: 0.75,
    });

    const countryMap: Record<string, Hotspot> = {
      PK: climateHotspots[0],
      Pakistan: climateHotspots[0],
      IN: climateHotspots[1],
      India: climateHotspots[1],
      BD: climateHotspots[2],
      Bangladesh: climateHotspots[2],
      NP: climateHotspots[3],
      Nepal: climateHotspots[3],
      LK: climateHotspots[4],
      'Sri Lanka': climateHotspots[4],
    };

    polygonSeries.mapPolygons.template.events.on('pointerover', (ev) => {
      const ctx = ev.target.dataItem?.dataContext as { id?: string; name?: string } | undefined;
      const matched = (ctx?.id && countryMap[ctx.id]) || (ctx?.name && countryMap[ctx.name]);
      setHoveredHotspot(matched || null);
    });

    polygonSeries.mapPolygons.template.events.on('pointerout', () => {
      setHoveredHotspot(null);
    });

    const pointSeries = chart.series.push(am5map.MapPointSeries.new(root, {}));

    pointSeries.bullets.push((bulletRoot, _series, dataItem) => {
      const data = dataItem.dataContext as Hotspot;

      const container = am5.Container.new(bulletRoot, {
        cursorOverStyle: 'pointer',
      });

      const outerPulse = container.children.push(
        am5.Circle.new(bulletRoot, {
          radius: 15,
          fill: am5.color(data ? data.color : 0x48b302),
          fillOpacity: 0.28,
        })
      );

      const circle = container.children.push(
        am5.Circle.new(bulletRoot, {
          radius: 8,
          fill: am5.color(data ? data.color : 0x48b302),
          stroke: am5.color(0xffffff),
          strokeWidth: 2,
        })
      );

      outerPulse.animate({
        key: 'scale',
        from: 1,
        to: 1.85,
        duration: 1800,
        loops: Infinity,
        easing: am5.ease.out(am5.ease.cubic),
      });

      outerPulse.animate({
        key: 'opacity',
        from: 0.6,
        to: 0,
        duration: 1800,
        loops: Infinity,
        easing: am5.ease.out(am5.ease.cubic),
      });

      container.events.on('pointerover', () => {
        if (data) setHoveredHotspot(data);
      });

      container.events.on('pointerout', () => {
        setHoveredHotspot(null);
      });

      circle.events.on('click', () => {
        if (data) setHoveredHotspot(data);
      });

      return am5.Bullet.new(bulletRoot, {
        sprite: container,
      });
    });

    climateHotspots.forEach((spot) => {
      pointSeries.pushDataItem({
        geometry: { type: 'Point', coordinates: [spot.longitude, spot.latitude] },
        dataContext: spot,
      } as any);
    });

    chart.set('zoomControl', am5map.ZoomControl.new(root, {}));
    chart.appear(1000, 100);

    return () => {
      containerEl.removeEventListener('mouseenter', handleMouseEnter);
      containerEl.removeEventListener('mouseleave', handleMouseLeave);
      stopAutoRotation();
      root.dispose();
    };
  }, []);

  return (
    <section className="py-24 bg-white text-slate-900 relative overflow-hidden">
      {/* Subtle Brand Ambient Accents */}
      <div className="absolute top-0 right-1/4 w-96 h-96 bg-[#48b302]/5 rounded-full blur-3xl pointer-events-none" />
      <div className="absolute bottom-0 left-1/4 w-96 h-96 bg-sky-500/5 rounded-full blur-3xl pointer-events-none" />

      <div className="w-full max-w-[1600px] mx-auto px-4 sm:px-6 lg:px-8 relative z-10">
        {/* Centered Header */}
        <div className="text-center max-w-[1600px] mx-auto mb-10">
          <h2 className="text-3xl md:text-5xl font-heading font-bold text-slate-900 tracking-tight leading-tight">
            <span className="block">Mapping Our Climate Impact</span>
            <span className="block text-[#48b302] mt-2">
              OUR REGIONAL &amp; GLOBAL FOOTPRINT
            </span>
          </h2>
          <p className="text-slate-600 text-base md:text-lg mt-4 max-w-4xl mx-auto leading-relaxed">
            Explore the regions where WCS is driving climate research, strengthening resilience, and supporting informed decision-making through Climate Risk &amp; Adaptation assessments.
          </p>
        </div>

        {/* Full-Width Borderless Large 3D Globe */}
        <div className="relative w-full max-w-[1150px] mx-auto">
          <div ref={mapChartDivRef} className="w-full h-[540px] md:h-[680px]" />

          {/* Floating Hover Callout Card */}
          {hoveredHotspot &&
            (() => {
              const isNearTop = (tooltipPos?.y || 320) < 250;
              return (
                <div
                  className={`absolute z-50 pointer-events-none transform -translate-x-1/2 transition-all duration-150 ${
                    isNearTop ? 'mt-3' : '-translate-y-full mb-3'
                  }`}
                  style={{
                    left: tooltipPos
                      ? Math.max(
                          170,
                          Math.min(tooltipPos.x, (mapChartDivRef.current?.clientWidth || 800) - 170)
                        )
                      : 400,
                    top: tooltipPos ? (isNearTop ? tooltipPos.y + 16 : tooltipPos.y - 12) : 260,
                  }}
                >
                  <div className="relative bg-white/95 text-slate-900 p-5 rounded-2xl shadow-xl border border-slate-200 backdrop-blur-md w-[330px]">
                    {isNearTop ? (
                      <div className="absolute -top-2 left-1/2 -translate-x-1/2 w-0 h-0 border-l-[8px] border-l-transparent border-r-[8px] border-r-transparent border-b-[8px] border-b-white" />
                    ) : (
                      <div className="absolute -bottom-2 left-1/2 -translate-x-1/2 w-0 h-0 border-l-[8px] border-l-transparent border-r-[8px] border-r-transparent border-t-[8px] border-t-white" />
                    )}

                    <div className="flex items-center justify-between gap-2 mb-2">
                      <span className="text-[10px] font-bold uppercase tracking-widest px-2.5 py-0.5 rounded-full bg-[#48b302]/10 text-[#3a8f02]">
                        {hoveredHotspot.country}
                      </span>
                      <span className="text-xs font-semibold text-slate-700 flex items-center gap-1">
                        <FolderGit2 className="w-3.5 h-3.5 text-[#48b302]" />
                        <span>{hoveredHotspot.projectCount} Active Projects</span>
                      </span>
                    </div>

                    <h4 className="font-heading font-bold text-base text-slate-900 mb-1.5 leading-snug">
                      {hoveredHotspot.title}
                    </h4>

                    <p className="text-xs text-slate-600 leading-relaxed mb-3">
                      {hoveredHotspot.description}
                    </p>

                    <div className="border-t border-slate-100 pt-2.5 space-y-1.5">
                      <div className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">
                        Active Regional Projects
                      </div>
                      {hoveredHotspot.projects.slice(0, 3).map((p, idx) => (
                        <div key={idx} className="flex items-start gap-1.5 text-[11px] text-slate-700">
                          <CheckCircle2 className="w-3 h-3 text-[#48b302] flex-shrink-0 mt-0.5" />
                          <span className="truncate">{p.title}</span>
                        </div>
                      ))}
                      {hoveredHotspot.projects.length > 3 && (
                        <div className="text-[10px] text-[#3a8f02] font-semibold pt-0.5">
                          + {hoveredHotspot.projects.length - 3} more projects in {hoveredHotspot.country}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              );
            })()}
        </div>
      </div>
    </section>
  );
};

export default ClimateMapChart;
