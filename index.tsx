/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
*/
import { GoogleGenAI, Chat, GenerateContentResponse } from "@google/genai";
import { jsPDF } from "jspdf";
import html2canvas from "html2canvas";

// OpenLayers imports
import Map from 'ol/Map.js';
import View from 'ol/View.js';
import TileLayer from 'ol/layer/Tile.js';
import OSM from 'ol/source/OSM.js';
import XYZ from 'ol/source/XYZ.js'; // Added for satellite/terrain
import { fromLonLat, toLonLat } from 'ol/proj.js';
import Feature from 'ol/Feature.js';
import Point from 'ol/geom/Point.js';
import VectorLayer from 'ol/layer/Vector.js';
import VectorSource from 'ol/source/Vector.js';
import Style from 'ol/style/Style.js';
import CircleStyle from 'ol/style/Circle.js';
import Fill from 'ol/style/Fill.js';
import Stroke from 'ol/style/Stroke.js';
import Icon from 'ol/style/Icon.js';
import Draw, { DrawEvent, Options as DrawOptions } from 'ol/interaction/Draw.js';
import { getArea, getLength } from 'ol/sphere.js';
import Polygon from 'ol/geom/Polygon.js';
import LineString from 'ol/geom/LineString.js';
import Overlay from 'ol/Overlay.js';
import Select, { SelectEvent } from 'ol/interaction/Select.js';
import { click } from 'ol/events/condition.js';
import Modify, { ModifyEvent } from 'ol/interaction/Modify.js';
import GeoJSON from 'ol/format/GeoJSON.js';
import KML from 'ol/format/KML.js';
import { isEmpty } from 'ol/extent.js';
import { LoadFunction } from 'ol/Tile.js'; // Import Tile type for tileLoadFunction
import ImageTile from 'ol/ImageTile.js'; // Import ImageTile for casting in tileLoadFunction
import { unByKey } from 'ol/Observable.js';
import { EventsKey } from 'ol/events.js';
import Geometry from "ol/geom/Geometry.js";
import { MapBrowserEvent } from "ol";
import { defaults as defaultControls } from 'ol/control.js';
import Zoom from 'ol/control/Zoom.js';


console.log("ThePlanner.Green Map UI Initialized with Enhanced Toolbars & Session Management");

// --- Gemini AI Initialization ---
let ai: GoogleGenAI | null = null;
let chat: Chat | null = null;
try {
    ai = new GoogleGenAI({ apiKey: process.env.API_KEY! });
    console.log("GoogleGenAI SDK initialized.");
} catch (error) {
    console.error("Failed to initialize GoogleGenAI:", error);
    alert("Could not initialize the AI service. Please check your API key configuration.");
}


// --- SVG Icons ---
const SVG_ICON_HOUSE = '<svg viewBox="0 0 24 24"><path fill="currentColor" d="M12 3L2 12h3v8h14v-8h3L12 3zm0 2.69l5 4.5V19h-3v-6H10v6H7V10.19l5-4.5z"/></svg>';
const SVG_ICON_WATER_FEATURE = '<svg viewBox="0 0 24 24"><path fill="currentColor" d="M12 2a10 10 0 00-10 10c0 4.48 2.94 8.28 7 9.58V12H7v-2h2V7.5C9 5.56 10.57 4 12.5 4S16 5.56 16 7.5V10h2v2h-2v9.58c4.06-1.3 7-5.1 7-9.58A10 10 0 0012 2z"/></svg>'; // Water drop combined with a marker idea
const SVG_ICON_TREE = '<svg viewBox="0 0 24 24"><path fill="currentColor" d="M18.5 12h-5v10h-3V12h-5L12 2z"/></svg>';
const SVG_ICON_PLUG = '<svg viewBox="0 0 24 24"><path fill="currentColor" d="M16 7V3h-2v4h-4V3H8v4C7.45 7 7 7.45 7 8v5.5c0 .83.67 1.5 1.5 1.5S10 14.33 10 13.5V11h4v2.5c0 .83.67 1.5 1.5 1.5s1.5-.67 1.5-1.5V8c0-.55-.45-1-1-1zm-6 0h4V5h-4v2zm6 11.5c0 .28-.22.5-.5.5s-.5-.22-.5-.5V16h-1v2.5c0 .28-.22.5-.5.5s-.5-.22-.5-.5V16h-1v2.5c0 .28-.22.5-.5.5s-.5-.22-.5-.5V16h-1v2.5c0 .28-.22.5-.5.5s-.5-.22-.5-.5V16H8v2.5c0 .28-.22.5-.5.5S7 18.78 7 18.5V16H5v3c0 1.1.9 2 2 2h10c1.1 0 2-.9 2-2v-3h-2v2.5z"/></svg>';


// --- Map Initialization ---
const mapElement = document.getElementById('map');
let olMap: Map | null = null;
let markerLayer: VectorLayer<VectorSource<Feature<Point>>> | null = null;
let drawLayer: VectorLayer<VectorSource<Feature<Polygon | LineString | Point>>> | null = null;
let drawSource: VectorSource<Feature<Polygon | LineString | Point>> | null = null;
let currentDrawInteraction: Draw | null = null;
let tooltipOverlay: Overlay | null = null;
let mapTooltipElement: HTMLElement | null = null;
let selectInteraction: Select | null = null;
let selectedFeatureForTagging: Feature<Polygon | LineString | Point> | null = null;
let currentModifyInteraction: Modify | null = null;
let isEditingGeometry: boolean = false;
let preModifyGeometry: (Point | LineString | Polygon) | null = null;
let currentMeasureInteraction: Draw | null = null;
let measureLayer: VectorLayer<VectorSource<Feature<Polygon | LineString>>>;
let measureSource: VectorSource<Feature<Polygon | LineString>>;
let measureTooltip: Overlay | null = null;
let measureTooltipElement: HTMLElement | null = null;
let sketch: Feature | null;
let listener: EventsKey;


// Base map layers
let osmLayer: TileLayer<OSM>;
let satelliteLayer: TileLayer<XYZ>;
let terrainLayer: TileLayer<XYZ>;


const MAP_PROJECTION = 'EPSG:3857'; // Web Mercator
const GEODESIC_PROJECTION = 'EPSG:4326'; // WGS84 for geodesic calculations

interface SiteCoordinates {
    lat: number;
    lng: number;
}

type DataProvenance = 'API_ESTIMATE' | 'REGIONAL_ASSUMPTION' | 'VERIFIED' | 'MISSING_DATA' | 'COMPUTED';

interface SiteAnalysis {
    coords: SiteCoordinates;
    fetchedAtIso: string;
    soil: {
        provenance: DataProvenance;
        source: string;
        summary: string;
        phEstimate?: number;
        clayPercent?: number;
        siltPercent?: number;
        sandPercent?: number;
        drainageRisk: 'low' | 'moderate' | 'high' | 'unknown';
    };
    sunPath: {
        provenance: DataProvenance;
        sunrise?: string;
        sunset?: string;
        winterNoonAltDeg: number;
        summerNoonAltDeg: number;
        ghiWm2?: number;
        dailyGhiMJm2?: number;
    };
    wind: {
        provenance: DataProvenance;
        speedMs?: number;
        gustMs?: number;
        directionDeg?: number;
        calmHourPercent?: number;
        stagnationFlag?: boolean;
    };
    aqi: {
        provenance: DataProvenance;
        usAqi?: number;
        pm25?: number;
        pm10?: number;
        no2?: number;
        o3?: number;
        category: 'Good' | 'Moderate' | 'USG' | 'Unhealthy' | 'Very Unhealthy' | 'Hazardous' | 'Unavailable';
        hourlyAqi: number[];
        peak24h?: number;
        peak7d?: number;
        ventilationRisk: boolean;
    };
    scores: {
        ecological: number | null;
        development: number | null;
        overall: number | null;
    };
    sourceErrors: string[];
}

let activeCoords: SiteCoordinates | null = null;
let siteAnalysis: SiteAnalysis | null = null;
let siteAnalysisRequestId = 0;
let siteWindOverlay: Overlay | null = null;
let siteWindArrowElement: HTMLElement | null = null;

// --- Undo/Redo State ---
interface Action {
    type: 'add' | 'remove-one' | 'clear' | 'modify';
    features: Feature<Polygon | LineString | Point>[];
    oldGeometries?: (Polygon | LineString | Point | undefined)[]; // For modify
    newGeometries?: (Polygon | LineString | Point | undefined)[]; // For modify
    state?: { // Optional state for clear action
        featureIdCounter: number;
        currentStyleIndex: number;
        featureStyleCache: { [key: string]: StyleInfo };
        visibleFeatureTypes: { [key: string]: boolean };
    }
}
let actionHistory: Action[] = [];
let redoStack: Action[] = [];

// --- Predefined Styles for Drawn Features ---
const PREDEFINED_COLORS = [
    { fill: 'rgba(255, 87, 34, 0.4)', stroke: 'rgba(255, 87, 34, 0.9)' },  // Deep Orange
    { fill: 'rgba(33, 150, 243, 0.4)', stroke: 'rgba(33, 150, 243, 0.9)' }, // Blue
    { fill: 'rgba(255, 193, 7, 0.4)', stroke: 'rgba(255, 193, 7, 0.9)' },   // Amber
    { fill: 'rgba(76, 175, 80, 0.4)', stroke: 'rgba(76, 175, 80, 0.9)' },   // Green
    { fill: 'rgba(156, 39, 176, 0.4)', stroke: 'rgba(156, 39, 176, 0.9)' }, // Purple
    { fill: 'rgba(233, 30, 99, 0.4)', stroke: 'rgba(233, 30, 99, 0.9)' },   // Pink
    { fill: 'rgba(0, 188, 212, 0.4)', stroke: 'rgba(0, 188, 212, 0.9)' },   // Cyan
    { fill: 'rgba(103, 58, 183, 0.4)', stroke: 'rgba(103, 58, 183, 0.9)'}, // Deep Purple
];
let currentStyleIndex = 0;
let featureIdCounter = 0;
let featureStyleCache: { [key: string]: StyleInfo } = {};
let visibleFeatureTypes: { [key: string]: boolean } = {};
let selectedLegendItem: HTMLElement | null = null;

const selectedStyle = new Style({
    fill: new Fill({ color: 'rgba(255, 255, 0, 0.3)' }), // Bright yellow fill
    stroke: new Stroke({ color: 'rgba(255, 223, 0, 1)', width: 4, lineDash: [5,5] }), // Dashed highlight
    image: new CircleStyle({ // Fallback for points, or if points used circles. Icons will get outlined effectively by this stroke.
        radius: 9,
        fill: new Fill({ color: 'rgba(255, 255, 0, 0.5)' }),
        stroke: new Stroke({ color: 'rgba(255, 223, 0, 1)', width: 3 }),
    }),
});

interface StyleInfo {
    style: Style;
    fillColor: string;
    strokeColor: string;
    lineDash?: number[] | null;
    strokeDash?: number[] | null;
    iconSVG?: string | null;
}

interface FeatureDefinition {
    id: string;
    label: string;
    baseGeoType: 'Polygon' | 'LineString' | 'Point';
    defaultStrokeDash?: number[] | null; // For polygons
    defaultLineDash?: number[] | null; // For lines
    defaultIconSVG?: string; // For points
}
interface FeatureCategory {
    name: string;
    features: FeatureDefinition[];
}
const featureLibrary: FeatureCategory[] = [
    {
        name: 'AI Tools',
        features: [
            { id: 'AIGeneratedPlot', label: '🪄 AI Generated Plot', baseGeoType: 'Polygon' },
        ]
    },
    {
        name: 'Land & Zoning',
        features: [
            { id: 'PropertyBoundary', label: '🔷 Property Boundary', baseGeoType: 'Polygon', defaultStrokeDash: null },
            { id: 'PlanningZone', label: '🟢 Planning Zone', baseGeoType: 'Polygon', defaultStrokeDash: [15, 10] },
            { id: 'ConservationArea', label: '🌿 Conservation Area', baseGeoType: 'Polygon', defaultStrokeDash: [2, 8] },
            { id: 'ExclusionZone', label: '⛔ Exclusion Zone', baseGeoType: 'Polygon', defaultStrokeDash: [10, 5, 2, 5] },
        ]
    },
    {
        name: 'Water Management',
        features: [
            { id: 'WaterCatchment', label: '💧 Water Catchment', baseGeoType: 'Polygon' },
            { id: 'Pond', label: '🏞️ Pond / Lake', baseGeoType: 'Polygon' },
            { id: 'DrainageLine', label: '🌊 Drainage Line', baseGeoType: 'LineString' },
            { id: 'Swale', label: '〰️ Swale / Berm', baseGeoType: 'LineString', defaultLineDash: [10, 5] },
            { id: 'Pipeline', label: '🚰 Pipeline', baseGeoType: 'LineString', defaultLineDash: [20, 5, 5, 5] },
        ]
    },
     {
        name: 'Infrastructure & Utilities',
        features: [
            { id: 'Road', label: '🛤️ Path / Road', baseGeoType: 'LineString', defaultLineDash: [10, 8] },
            { id: 'Fence', label: '🚧 Fence / Wall', baseGeoType: 'LineString', defaultLineDash: [5, 5] },
            { id: 'UtilityCorridor', label: '⚡ Utility Corridor', baseGeoType: 'LineString', defaultLineDash: [15, 5, 5, 5] },
            { id: 'Structure', label: '🏠 Structure', baseGeoType: 'Point', defaultIconSVG: SVG_ICON_HOUSE },
            { id: 'UtilityPoint', label: '🔌 Utility Point', baseGeoType: 'Point', defaultIconSVG: SVG_ICON_PLUG },
        ]
    },
    {
        name: 'Natural & Ecological Features',
        features: [
             { id: 'VegetationPoint', label: '🌳 Significant Tree', baseGeoType: 'Point', defaultIconSVG: SVG_ICON_TREE },
             { id: 'WaterFeaturePoint', label: '💧 Water Feature', baseGeoType: 'Point', defaultIconSVG: SVG_ICON_WATER_FEATURE },
             { id: 'ContourLine', label: '📏 Contour Line', baseGeoType: 'LineString', defaultLineDash: [2, 6] },
        ]
    }
];

function findFeatureDefinition(subToolId: string): FeatureDefinition | undefined {
    for (const category of featureLibrary) {
        const feature = category.features.find(f => f.id === subToolId);
        if (feature) return feature;
    }
    return undefined;
}

function createStyleFromInfo(definition: FeatureDefinition, colors: { fill: string, stroke: string }): Style {
    const { baseGeoType, defaultIconSVG, defaultLineDash, defaultStrokeDash } = definition;
    let style: Style;

    if (baseGeoType === 'Point') {
        if (defaultIconSVG) {
            style = new Style({
                image: new Icon({
                    src: 'data:image/svg+xml;utf8,' + encodeURIComponent(defaultIconSVG),
                    color: colors.stroke,
                    scale: 1.5,
                    anchor: [0.5, 0.5],
                })
            });
        } else {
            style = new Style({
                image: new CircleStyle({
                    radius: 7,
                    fill: new Fill({ color: colors.fill }),
                    stroke: new Stroke({ color: colors.stroke, width: 2 }),
                }),
            });
        }
    } else if (baseGeoType === 'LineString') {
        style = new Style({
            stroke: new Stroke({
                color: colors.stroke,
                width: 3,
                lineDash: defaultLineDash || undefined,
            }),
        });
    } else { // Polygon
        style = new Style({
            fill: new Fill({ color: colors.fill }),
            stroke: new Stroke({
                color: colors.stroke,
                width: 3,
                lineDash: defaultStrokeDash || undefined,
            }),
        });
    }
    return style;
}


function createFeatureStyleInfo(subToolId: string, overrideColors?: { fill: string, stroke: string }): StyleInfo {
    // Check cache first for consistency
    if (featureStyleCache[subToolId] && !overrideColors) {
        return featureStyleCache[subToolId];
    }
    
    const definition = findFeatureDefinition(subToolId);
    if (!definition) {
        console.error(`No feature definition found for ID: ${subToolId}`);
        // Return a fallback style
        const fallbackColors = { fill: 'rgba(128,128,128,0.4)', stroke: 'rgba(128,128,128,0.8)' };
        return {
            style: new Style({
                fill: new Fill({ color: fallbackColors.fill }),
                stroke: new Stroke({ color: fallbackColors.stroke, width: 2 })
            }),
            fillColor: fallbackColors.fill,
            strokeColor: fallbackColors.stroke,
        };
    }
    
    const colorSet = overrideColors || PREDEFINED_COLORS[currentStyleIndex % PREDEFINED_COLORS.length];
    
    const style = createStyleFromInfo(definition, colorSet);
    
    const styleInfo = {
        style,
        fillColor: colorSet.fill,
        strokeColor: colorSet.stroke,
        lineDash: definition.defaultLineDash,
        strokeDash: definition.defaultStrokeDash,
        iconSVG: definition.defaultIconSVG,
    };
    
    featureStyleCache[subToolId] = styleInfo;
    if (!overrideColors) {
        currentStyleIndex++; // Only increment when a new style is created, not when loading
    }

    return styleInfo;
}

function finishEditingGeometry() {
    if (olMap && currentModifyInteraction) {
        olMap.removeInteraction(currentModifyInteraction);
        currentModifyInteraction = null;
    }
    isEditingGeometry = false;
    preModifyGeometry = null;

    if (selectInteraction) {
        selectInteraction.setActive(true);
    }
    updateTaggingUI();
}

function updateTaggingUI() {
    if (!taggingSection || !selectedFeatureIndicator || !featureTagInput || !saveTagBtn || !editGeometryBtn || !deleteFeatureBtn) return;

    if (selectedFeatureForTagging) {
        taggingSection.classList.remove('hidden');

        const featureId = selectedFeatureForTagging.get('featureId');
        const toolSubType = selectedFeatureForTagging.get('toolSubType') || 'Feature';
        selectedFeatureIndicator.textContent = `Selected: ${toolSubType.replace(/([A-Z])/g, ' $1').trim()} #${featureId}`;

        featureTagInput.value = selectedFeatureForTagging.get('userTag') || '';
        featureTagInput.disabled = false;
        saveTagBtn.disabled = false;
        editGeometryBtn.disabled = false;
        deleteFeatureBtn.disabled = false;


        const isEditing = isEditingGeometry;
        featureTagInput.disabled = isEditing;
        saveTagBtn.disabled = isEditing;
        deleteFeatureBtn.disabled = isEditing;

        if (isEditing) {
            editGeometryBtn.textContent = '✅ Finish Editing';
            editGeometryBtn.classList.add('active');
        } else {
            editGeometryBtn.textContent = '✏️ Edit Geometry';
            editGeometryBtn.classList.remove('active');
        }
    } else {
        taggingSection.classList.add('hidden');
        featureTagInput.disabled = true;
        saveTagBtn.disabled = true;
        editGeometryBtn.disabled = true;
        deleteFeatureBtn.disabled = true;

        if (isEditingGeometry) {
            // If we deselected while editing, cancel the edit.
            finishEditingGeometry();
        }
    }
}


if (mapElement) {
    const markerVectorSource = new VectorSource<Feature<Point>>();
    markerLayer = new VectorLayer({
        source: markerVectorSource,
        style: new Style({
            image: new CircleStyle({
                radius: 7,
                fill: new Fill({ color: 'rgba(229, 28, 35, 0.9)' }),
                stroke: new Stroke({ color: 'white', width: 2.5 }),
            }),
        }),
    });

    drawSource = new VectorSource();
    drawLayer = new VectorLayer({
        source: drawSource,
        style: (feature) => {
            const subType = feature.get('toolSubType');

            // Handle visibility first based on the legend toggles
            if (subType && visibleFeatureTypes[subType] === false) {
                return null;
            }

            // The layer style function overrides the Select interaction's style,
            // so we must manually apply the selected style here.
            if (selectInteraction) {
                const selectedFeatures = selectInteraction.getFeatures().getArray();
                const featureId = feature.get('featureId');
                // We check by a unique feature ID because the 'feature' object in the
                // style function can be a lightweight 'RenderFeature' which is not the same
                // object instance as the full 'Feature'.
                if (selectedFeatures.some(f => f.get('featureId') === featureId)) {
                    return selectedStyle;
                }
            }

            // For non-selected features, get the style from our cache using its subtype.
            if (subType) {
                const styleInfo = featureStyleCache[subType];
                if (styleInfo) {
                    return styleInfo.style;
                }
            }
            
            // Fallback if no style is found for any reason.
            return null;
        }
    });

    measureSource = new VectorSource();
    const measureStyle = new Style({
        fill: new Fill({ color: 'rgba(255, 204, 0, 0.3)' }),
        stroke: new Stroke({ color: '#ffcc00', width: 3, lineDash: [10, 5] }),
        image: new CircleStyle({
            radius: 5,
            fill: new Fill({ color: '#ffcc00' }),
        }),
    });
    measureLayer = new VectorLayer({
        source: measureSource,
        style: measureStyle,
    });

    osmLayer = new TileLayer({
        source: new OSM({
            crossOrigin: 'anonymous', // Required for map snapshot functionality
        }),
    });

    // Custom Tile Load Function for diagnostics
    const diagnosticTileLoadFunction: LoadFunction = (tile, src) => {
        const imageTile = tile as ImageTile; // Cast to ImageTile
        const image = imageTile.getImage() as HTMLImageElement;
        image.onload = () => {
            // console.log(`Tile loaded successfully: ${src}`);
        };
        image.onerror = () => {
            console.error(`Error loading tile: ${src}. Check network connectivity, CORS, and browser extensions.`);
        };
        image.src = src;
    };

    satelliteLayer = new TileLayer({
        source: new XYZ({
            url: 'https://services.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
            attributions: 'Tiles &copy; Esri & Source: Esri, Maxar, Earthstar Geographics, and the GIS User Community',
            maxZoom: 19,
            crossOrigin: 'anonymous',
            tileLoadFunction: diagnosticTileLoadFunction, 
        }),
        visible: false
    });
    terrainLayer = new TileLayer({
        source: new XYZ({
            url: 'https://services.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/{z}/{y}/{x}',
            attributions: 'Tiles &copy; Esri &mdash; Esri, DeLorme, NAVTEQ, TomTom, Intermap, iPC, USGS, FAO, NPS, NRCAN, GeoBase, Kadaster NL, Ordnance Survey, Esri Japan, METI, Esri China (Hong Kong), and the GIS User Community',
            maxZoom: 19,
            crossOrigin: 'anonymous',
            tileLoadFunction: diagnosticTileLoadFunction,
        }),
        visible: false
    });


    olMap = new Map({
        target: mapElement,
        layers: [
            osmLayer,      // Street View (default visible)
            satelliteLayer, // Satellite View
            terrainLayer,   // Terrain View
            markerLayer,   // Location marker layer
            drawLayer,      // User drawings layer
            measureLayer,   // Temporary measurement drawings
        ],
        view: new View({ center: fromLonLat([73.88500, 15.49150]), zoom: 16, projection: MAP_PROJECTION }),
        controls: defaultControls({
            zoom: false, // disable the default zoom
            attribution: true,
            rotate: false,
        }).extend([
            new Zoom({ className: 'custom-ol-zoom' }) // add a new zoom with a custom class
        ]),
    });

    siteWindArrowElement = document.createElement('div');
    siteWindArrowElement.className = 'site-wind-map-arrow hidden';
    siteWindArrowElement.setAttribute('aria-label', 'Wind direction at active site');
    siteWindArrowElement.innerHTML = '<span aria-hidden="true">↑</span>';
    siteWindOverlay = new Overlay({
        element: siteWindArrowElement,
        offset: [22, -20],
        positioning: 'center-center',
        stopEvent: false,
    });
    olMap.addOverlay(siteWindOverlay);

    mapTooltipElement = document.getElementById('map-tooltip');
    if (mapTooltipElement) {
        tooltipOverlay = new Overlay({
            element: mapTooltipElement,
            offset: [15, 0],
            positioning: 'center-left',
        });
        olMap.addOverlay(tooltipOverlay);

        olMap.on('pointermove', (evt) => {
            if (evt.dragging || !tooltipOverlay || !mapTooltipElement || isEditingGeometry) {
                mapTooltipElement.classList.add('hidden');
                return;
            }
            const pixel = olMap!.getEventPixel(evt.originalEvent as UIEvent);
            let featureFound: Feature<Polygon | LineString | Point> | null = null;

            olMap!.forEachFeatureAtPixel(pixel, (feature) => {
                 if (drawSource?.getFeatures().includes(feature as Feature<Polygon | LineString | Point>)) {
                    featureFound = feature as Feature<Polygon | LineString | Point>;
                }
                return !!featureFound;
            }, { hitTolerance: 5, layerFilter: (layer) => layer === drawLayer });

            if (featureFound) {
                const featureIdText = featureFound.get('featureId') ? `#${featureFound.get('featureId')}` : '';
                const toolSubType = featureFound.get('toolSubType') as string || featureFound.get('featureType') as string || 'Feature';
                const featureDetailsText = featureFound.get('featureDetails') as string || 'No details.';
                const userTag = featureFound.get('userTag') as string;

                let tooltipHTML = `<strong>${toolSubType.replace(/([A-Z])/g, ' $1').trim()} ${featureIdText}</strong>`;
                tooltipHTML += `<br>${featureDetailsText}`;
                if (userTag) {
                    tooltipHTML += `<span class="tag-display">Tag: ${userTag}</span>`;
                }

                mapTooltipElement.innerHTML = tooltipHTML;
                tooltipOverlay.setPosition(evt.coordinate);
                mapTooltipElement.classList.remove('hidden');
            } else {
                mapTooltipElement.classList.add('hidden');
            }
        });
    }

    measureTooltipElement = document.getElementById('measure-tooltip');
    if (measureTooltipElement) {
        measureTooltip = new Overlay({
            element: measureTooltipElement,
            offset: [0, -15],
            positioning: 'bottom-center',
            stopEvent: false,
            insertFirst: false,
        });
        olMap.addOverlay(measureTooltip);
    }

    selectInteraction = new Select({
        condition: click,
        layers: [drawLayer!],
        style: selectedStyle,
        multi: true, // Allow multi-select for legend interaction
    });
    olMap.addInteraction(selectInteraction);

    selectInteraction.on('select', (event: SelectEvent) => {
        const selectedFeatures = event.selected;
        if (selectedFeatures.length > 0) {
            // When multiple are selected (by legend), tag the first one.
            // When one is selected (by click), tag that one.
            selectedFeatureForTagging = selectedFeatures[0] as Feature<Polygon | LineString | Point>;
        } else {
            selectedFeatureForTagging = null;
        }

        if (selectedLegendItem && event.mapBrowserEvent) {
             selectedLegendItem.classList.remove('selected');
             selectedLegendItem = null;
        }

        if (isEditingGeometry && selectedFeatureForTagging !== event.target?.getFeatures().getArray()[0]) {
            finishEditingGeometry();
        }
        updateTaggingUI();
    });

    console.log("OpenLayers Map initialized.");
} else {
    console.error("Map element with ID 'map' not found.");
}

const togglePanelBtn = document.getElementById('toggle-panel-btn') as HTMLButtonElement | null;
const panelContent = document.querySelector('#control-panel .panel-content') as HTMLElement | null;
const generateBlueprintBtn = document.getElementById('generate-blueprint-btn') as HTMLButtonElement | null;
const landLocationInput = document.getElementById('land-location') as HTMLInputElement | null;
const definePurposeSelect = document.getElementById('define-purpose') as HTMLSelectElement | null;
const sustainabilityGoalSelect = document.getElementById('sustainability-goal') as HTMLSelectElement | null;
const projectPersonaSelect = document.getElementById('project-persona') as HTMLSelectElement | null;
const getSoilTypeBtn = document.getElementById('get-soil-type-btn') as HTMLButtonElement | null;
const soilTypeOutput = document.getElementById('soil-type-output') as HTMLElement | null;

// Land Classification Elements
const landTypeSelect = document.getElementById('land-type-select') as HTMLSelectElement | null;
const useCaseCategorySelect = document.getElementById('use-case-category-select') as HTMLSelectElement | null;
const exampleSelect = document.getElementById('example-select') as HTMLSelectElement | null;


const selectFeaturesBtn = document.getElementById('select-features-btn') as HTMLButtonElement | null;
const autoGeneratePlotBtn = document.getElementById('auto-generate-plot-btn') as HTMLButtonElement | null;
const measureToolsBtn = document.getElementById('measure-tools-btn') as HTMLButtonElement | null;
const undoBtn = document.getElementById('undo-btn') as HTMLButtonElement | null;
const redoBtn = document.getElementById('redo-btn') as HTMLButtonElement | null;
const saveSessionBtn = document.getElementById('save-session-btn') as HTMLButtonElement | null;
const clearDrawingsBtn = document.getElementById('clear-drawings-btn') as HTMLButtonElement | null;
const focusOnDrawingsBtn = document.getElementById('focus-on-drawings-btn') as HTMLButtonElement | null;
const exportGeoJsonBtn = document.getElementById('export-geojson-btn') as HTMLButtonElement | null;
const exportKmlBtn = document.getElementById('export-kml-btn') as HTMLButtonElement | null;


// Blueprint Modal Elements
const blueprintModalBackdrop = document.getElementById('blueprint-modal-backdrop') as HTMLElement | null;
const blueprintModal = document.getElementById('blueprint-modal') as HTMLElement | null;
const blueprintContent = document.getElementById('blueprint-content') as HTMLElement | null;
const blueprintCloseBtn = document.getElementById('blueprint-close-btn') as HTMLButtonElement | null;
const blueprintDownloadPdfBtn = document.getElementById('blueprint-download-pdf-btn') as HTMLButtonElement | null;
const blueprintEmailBtn = document.getElementById('blueprint-email-btn') as HTMLButtonElement | null;

// Legend Panel Elements
const layersLegendPanel = document.getElementById('layers-legend-panel') as HTMLElement | null;
const toggleLegendBtn = document.getElementById('toggle-legend-btn') as HTMLButtonElement | null;
const featureLegendContainer = document.getElementById('feature-legend-container') as HTMLElement | null;

const primaryToolButtons: HTMLButtonElement[] = [
    selectFeaturesBtn, measureToolsBtn, saveSessionBtn, clearDrawingsBtn, exportGeoJsonBtn, exportKmlBtn, autoGeneratePlotBtn
].filter(btn => btn !== null) as HTMLButtonElement[];

const featureLibraryContainer = document.getElementById('feature-library') as HTMLElement | null;
const measurementOutputEl = document.getElementById('measurement-output') as HTMLUListElement | null;
const measurementNoteEl = document.getElementById('measurement-note') as HTMLElement | null;


const taggingSection = document.getElementById('tagging-section') as HTMLElement | null;
const selectedFeatureIndicator = document.getElementById('selected-feature-indicator') as HTMLParagraphElement | null;
const featureTagInput = document.getElementById('feature-tag-input') as HTMLInputElement | null;
const saveTagBtn = document.getElementById('save-tag-btn') as HTMLButtonElement | null;
const editGeometryBtn = document.getElementById('edit-geometry-btn') as HTMLButtonElement | null;
const deleteFeatureBtn = document.getElementById('delete-feature-btn') as HTMLButtonElement | null;

// Map view toggle buttons (now inside legend panel)
const currentLocationBtn = document.getElementById('current-location-btn') as HTMLButtonElement | null;
const streetViewBtn = document.getElementById('street-view-btn') as HTMLButtonElement | null;
const satelliteViewBtn = document.getElementById('satellite-view-btn') as HTMLButtonElement | null;
const terrainViewBtn = document.getElementById('terrain-view-btn') as HTMLButtonElement | null;

// Tab elements
const tabButtons = document.querySelectorAll('.panel-tab');
const tabContents = document.querySelectorAll('.panel-tab-content');
const nextToDrawBtn = document.getElementById('next-to-draw-btn') as HTMLButtonElement | null;

// AI Chat Widget Elements
const chatToggleBtn = document.getElementById('chat-toggle-btn') as HTMLButtonElement | null;
const chatWidget = document.getElementById('chat-widget') as HTMLElement | null;
const chatCloseBtn = document.getElementById('chat-close-btn') as HTMLButtonElement | null;
const chatMessagesContainer = document.getElementById('chat-messages') as HTMLElement | null;
const chatInputForm = document.getElementById('chat-input-form') as HTMLFormElement | null;
const chatInput = document.getElementById('chat-input') as HTMLInputElement | null;
const chatSendBtn = document.getElementById('chat-send-btn') as HTMLButtonElement | null;

// Sustainability Score Elements
const sustainabilityScoreValueEl = document.getElementById('sustainability-score-value');
const ecologicalScoreValueEl = document.getElementById('ecological-score-value');
const efficiencyScoreValueEl = document.getElementById('efficiency-score-value');
const scoreMethodExplainerEl = document.getElementById('score-method-explainer');
const siteAnalysisStatusEl = document.getElementById('site-analysis-status');
const siteAnalysisCoordinatesEl = document.getElementById('site-analysis-coordinates');
const soilBaselineValueEl = document.getElementById('soil-baseline-value');
const soilBaselineProvenanceEl = document.getElementById('soil-baseline-provenance');
const sunBaselineValueEl = document.getElementById('sun-baseline-value');
const sunBaselineProvenanceEl = document.getElementById('sun-baseline-provenance');
const sunPathChartEl = document.getElementById('sun-path-chart');
const windBaselineValueEl = document.getElementById('wind-baseline-value');
const windBaselineProvenanceEl = document.getElementById('wind-baseline-provenance');
const windCompassArrowEl = document.getElementById('wind-compass-arrow');
const aqiBaselineValueEl = document.getElementById('aqi-baseline-value');
const aqiBaselineProvenanceEl = document.getElementById('aqi-baseline-provenance');
const aqiSparklineEl = document.getElementById('aqi-sparkline');
const siteScoreBreakdownEl = document.getElementById('site-score-breakdown');

// Onboarding Tour Elements
const onboardingBackdrop = document.getElementById('onboarding-backdrop') as HTMLElement | null;
const welcomeModal = document.getElementById('welcome-modal') as HTMLElement | null;
const startTourBtn = document.getElementById('start-tour-btn') as HTMLButtonElement | null;
const skipTourBtn = document.getElementById('skip-tour-btn') as HTMLButtonElement | null;
const startAppTourBtn = document.getElementById('start-app-tour-btn') as HTMLButtonElement | null;
const tourTip = document.getElementById('tour-tip') as HTMLElement | null;
const tourTipTitle = document.getElementById('tour-tip-title') as HTMLElement | null;
const tourTipText = document.getElementById('tour-tip-text') as HTMLElement | null;
const tourStepCounter = document.getElementById('tour-step-counter') as HTMLElement | null;
const tourPrevBtn = document.getElementById('tour-prev-btn') as HTMLButtonElement | null;
const tourNextBtn = document.getElementById('tour-next-btn') as HTMLButtonElement | null;
const tourEndBtn = document.getElementById('tour-end-btn') as HTMLButtonElement | null;

let activePrimaryToolCategory: 'Polygon' | 'LineString' | 'Point' | 'Select' | 'Measure' | 'AIGenerate' | null = 'Select';
let activeSecondaryTool: string | null = null;

// --- AI Chat Logic ---

// Function to initialize the chat session
function initializeChat() {
    if (!ai || chat) return; // Already initialized or AI failed to load

    const personaText = projectPersonaSelect?.value || 'Land Owner';
    const location = landLocationInput?.value.trim() || 'an unspecified location';

    const systemInstruction = `You are a world-class AI Land Intelligence Engine integrated into "ThePlanner.Green" web application.
Your purpose is to help the user, a "${personaText}", analyze their project at "${location}".

Your primary functions are:
1.  **Synthesize Data:** When the user asks a question like "What can I do with this land?" or "Analyze my plan," you must synthesize ALL the information provided: the project persona, goals, mapped features, their spatial relationships, and sustainability scores.
2.  **Provide Actionable Insights:** Don't just list data. Provide expert, actionable recommendations. Your analysis should be insightful, identifying opportunities, potential issues, and next steps.
3.  **Contextual Expertise:** Tailor your advice. An Urban Planner needs different insights than a Permaculture Designer. Refer to the user's persona and stated goals in your response.
4.  **Spatial Awareness:** You MUST comment on spatial relationships. If a structure is inside a conservation area, or a drainage line runs through a proposed building site, highlight this as a critical planning consideration.
5.  **Be Proactive:** Frame your answers to guide the user toward more sustainable and efficient outcomes.

When analyzing mapped data, refer to features by their type, ID, and tag (e.g., "The 'Conservation Area' #2, tagged 'Keep pristine', is well-placed...").
Remain focused on land planning, GIS, and sustainability. Do not engage in off-topic conversations.`;

    try {
        chat = ai.chats.create({
            model: 'gemini-2.5-flash-preview-04-17',
            config: {
                systemInstruction: systemInstruction,
            },
        });
        console.log("AI Chat initialized for persona:", personaText);
    } catch (error) {
        console.error("Failed to create chat session:", error);
        if (chatMessagesContainer) {
            addMessageToChat("Sorry, I couldn't connect to the AI chat service.", 'ai');
        }
    }
}

// Function to add a message to the chat UI
function addMessageToChat(message: string, sender: 'user' | 'ai', isLoading = false): HTMLElement {
    const messageWrapper = document.createElement('div');
    messageWrapper.classList.add('chat-message');

    const messageParagraph = document.createElement('p');
    // Use textContent to prevent XSS
    messageParagraph.textContent = message;

    if (isLoading) {
        messageWrapper.classList.add('loading-indicator');
    } else {
        messageWrapper.classList.add(sender === 'user' ? 'user-message' : 'ai-message');
    }

    messageWrapper.appendChild(messageParagraph);
    if (chatMessagesContainer) {
        chatMessagesContainer.appendChild(messageWrapper);
        // Ensure the new message is scrolled into view
        chatMessagesContainer.scrollTop = chatMessagesContainer.scrollHeight;
    }

    return messageWrapper;
}

// Function to toggle the chat widget visibility
function toggleChatWidget(show: boolean) {
    if (chatWidget && chatToggleBtn) {
        if (show) {
            initializeChat(); // Ensure chat is ready when widget is opened
            chatWidget.classList.remove('hidden');
            chatToggleBtn.classList.add('hidden');
            chatToggleBtn.classList.remove('has-new-message'); // Acknowledge new message
            chatInput?.focus();
        } else {
            chatWidget.classList.add('hidden');
            chatToggleBtn.classList.remove('hidden');
        }
    }
}

// Event Listeners for Chat
if (chatToggleBtn && chatWidget) {
    chatToggleBtn.addEventListener('click', () => toggleChatWidget(true));
}

if (chatCloseBtn) {
    chatCloseBtn.addEventListener('click', () => toggleChatWidget(false));
}

if (chatInputForm && chatInput && chatSendBtn && chatMessagesContainer) {
    chatInputForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const userInput = chatInput.value.trim();

        if (!userInput || !chat) {
            if(!chat) console.error("Chat not initialized. Cannot send message.");
            return;
        }

        // Disable form while processing
        chatInput.disabled = true;
        chatSendBtn.disabled = true;

        addMessageToChat(userInput, 'user');
        chatInput.value = '';

        const loadingIndicator = addMessageToChat('AI is thinking...', 'ai', true);
        
        try {
            const featureDataJSON = compileFeatureDataForAI();
            const fullPrompt = `Based on the following map data, answer the user's question.\n\nMAP DATA:\n${featureDataJSON}\n\nUSER QUESTION:\n${userInput}`;
            
            const stream = await chat.sendMessageStream({ message: fullPrompt });
            
            // Remove the "thinking" indicator and add a new bubble for the streaming response
            loadingIndicator.remove();
            const aiMessageElement = addMessageToChat('', 'ai');
            const aiMessageParagraph = aiMessageElement.querySelector('p');
            
            if (aiMessageParagraph) {
                let responseText = '';
                aiMessageParagraph.textContent = ' '; // Initialize with a space to ensure rendering
                for await (const chunk of stream) {
                    responseText += chunk.text;
                    aiMessageParagraph.textContent = responseText;
                    chatMessagesContainer.scrollTop = chatMessagesContainer.scrollHeight;
                }
            }

        } catch (error) {
            console.error("Error sending message to AI:", error);
            loadingIndicator.remove();
            addMessageToChat('Sorry, an error occurred while trying to get a response. Please try again.', 'ai');
        } finally {
            // Re-enable form
            chatInput.disabled = false;
            chatSendBtn.disabled = false;
            chatInput.focus();
        }
    });
}

/**
 * Parses decimal coordinates or coordinate pairs embedded in a Google Maps URL.
 */
function parseCoordinates(location: string): SiteCoordinates | null {
    const parsePair = (value: string): SiteCoordinates | null => {
        const match = value.match(/^\s*(-?\d{1,2}(?:\.\d+)?)\s*(?:,|\s)\s*(-?\d{1,3}(?:\.\d+)?)\s*$/);
        if (!match) return null;

        const lat = Number(match[1]);
        const lng = Number(match[2]);
        if (lat < -90 || lat > 90 || lng < -180 || lng > 180) {
            throw new Error("Latitude must be between -90 and 90, and longitude must be between -180 and 180.");
        }
        return { lat, lng };
    };

    const directPair = parsePair(location);
    if (directPair) return directPair;

    try {
        const url = new URL(location);
        const coordinatePair = url.searchParams.get('query')
            || url.searchParams.get('q')
            || url.searchParams.get('ll');
        if (coordinatePair) {
            const queryCoordinates = parsePair(coordinatePair);
            if (queryCoordinates) return queryCoordinates;
        }

        const pathMatch = url.pathname.match(/@(-?\d{1,2}(?:\.\d+)?),(-?\d{1,3}(?:\.\d+)?)/);
        if (pathMatch) return parsePair(`${pathMatch[1]},${pathMatch[2]}`);

        const encodedPairMatch = location.match(/!3d(-?\d{1,2}(?:\.\d+)?)!4d(-?\d{1,3}(?:\.\d+)?)/);
        if (encodedPairMatch) return parsePair(`${encodedPairMatch[1]},${encodedPairMatch[2]}`);
    } catch (error) {
        if (error instanceof Error && error.message.startsWith("Latitude must")) throw error;
    }

    return null;
}

interface OpenMeteoResponse {
    utc_offset_seconds?: number;
    current?: Record<string, unknown>;
    hourly?: Record<string, unknown>;
    daily?: Record<string, unknown>;
}

interface SoilGridsResponse {
    properties?: {
        layers?: Array<{
            name?: string;
            depths?: Array<{ values?: { mean?: number } }>;
        }>;
    };
}

async function fetchJson(url: string, timeoutMs = 7000): Promise<unknown> {
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), timeoutMs);
    try {
        const response = await fetch(url, { signal: controller.signal });
        if (!response.ok) throw new Error(`Request failed with HTTP ${response.status}.`);
        return await response.json();
    } finally {
        window.clearTimeout(timeout);
    }
}

async function geocodeLocation(location: string): Promise<SiteCoordinates> {
    const params = new URLSearchParams({ format: 'jsonv2', limit: '1', q: location });
    const results = await fetchJson(`https://nominatim.openstreetmap.org/search?${params.toString()}`);
    if (!Array.isArray(results) || results.length === 0) {
        throw new Error('No matching address was found. Try a more specific address or enter latitude, longitude.');
    }

    const firstResult = results[0] as { lat?: string; lon?: string };
    const lat = Number(firstResult.lat);
    const lng = Number(firstResult.lon);
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
        throw new Error('Address lookup returned invalid coordinates.');
    }
    return { lat, lng };
}

function getNumber(record: Record<string, unknown> | undefined, key: string): number | undefined {
    const value = record?.[key];
    if (typeof value !== 'number' || !Number.isFinite(value)) return undefined;
    return value;
}

function isSiteCoordinates(value: unknown): value is SiteCoordinates {
    if (!value || typeof value !== 'object') return false;
    const coords = value as Record<string, unknown>;
    return typeof coords.lat === 'number' &&
        Number.isFinite(coords.lat) &&
        coords.lat >= -90 &&
        coords.lat <= 90 &&
        typeof coords.lng === 'number' &&
        Number.isFinite(coords.lng) &&
        coords.lng >= -180 &&
        coords.lng <= 180;
}

function distanceBetweenCoordinatesKm(first: SiteCoordinates, second: SiteCoordinates): number {
    const radians = (degrees: number) => degrees * Math.PI / 180;
    const deltaLat = radians(second.lat - first.lat);
    const deltaLng = radians(second.lng - first.lng);
    const haversine = Math.sin(deltaLat / 2) ** 2 +
        Math.cos(radians(first.lat)) * Math.cos(radians(second.lat)) *
        Math.sin(deltaLng / 2) ** 2;
    return 6371 * 2 * Math.atan2(Math.sqrt(haversine), Math.sqrt(1 - haversine));
}

function isNearManjhawali(coords: SiteCoordinates): boolean {
    return distanceBetweenCoordinatesKm(coords, { lat: 28.37473, lng: 77.45875 }) <= 15;
}

function getSeriesLastHours(times: unknown, values: unknown, hours: number): number[] {
    if (!Array.isArray(times) || !Array.isArray(values)) return [];
    const cutoff = Date.now() - hours * 60 * 60 * 1000;
    const samples = times
        .map((time, index) => ({
            time: typeof time === 'number' ? time * 1000 : Date.parse(String(time)),
            value: values[index],
        }))
        .filter((sample): sample is { time: number; value: number } =>
            Number.isFinite(sample.time) &&
            sample.time >= cutoff &&
            sample.time <= Date.now() &&
            typeof sample.value === 'number' &&
            Number.isFinite(sample.value)
        )
        .slice(-Math.ceil(hours))
        .map(sample => sample.value);
    return samples;
}

function getSoilLayerValue(data: SoilGridsResponse | null, name: string): number | undefined {
    const layer = data?.properties?.layers?.find(item => item.name === name);
    const mean = layer?.depths?.[0]?.values?.mean;
    return typeof mean === 'number' && Number.isFinite(mean) ? mean : undefined;
}

async function generateSiteAnalysis(coords: SiteCoordinates): Promise<SiteAnalysis> {
    const soilParams = new URLSearchParams({
        lon: String(coords.lng),
        lat: String(coords.lat),
        depth: '0-5cm',
        value: 'mean',
    });
    ['phh2o', 'clay', 'silt', 'sand'].forEach(property => soilParams.append('property', property));

    const weatherParams = new URLSearchParams({
        latitude: String(coords.lat),
        longitude: String(coords.lng),
        current: 'wind_speed_10m,wind_direction_10m,wind_gusts_10m,shortwave_radiation',
        hourly: 'wind_speed_10m,wind_direction_10m,wind_gusts_10m,shortwave_radiation',
        daily: 'sunrise,sunset,shortwave_radiation_sum',
        past_days: '1',
        forecast_days: '1',
        timezone: 'auto',
        timeformat: 'unixtime',
        wind_speed_unit: 'ms',
    });
    const airParams = new URLSearchParams({
        latitude: String(coords.lat),
        longitude: String(coords.lng),
        current: 'us_aqi,pm10,pm2_5,nitrogen_dioxide,ozone',
        hourly: 'us_aqi,pm10,pm2_5,nitrogen_dioxide,ozone',
        past_days: '7',
        forecast_days: '1',
        timezone: 'auto',
        timeformat: 'unixtime',
    });

    const [soilResult, weatherResult, airResult] = await Promise.allSettled([
        fetchJson(`https://rest.isric.org/soilgrids/v2.0/properties/query?${soilParams.toString()}`),
        fetchJson(`https://api.open-meteo.com/v1/forecast?${weatherParams.toString()}`),
        fetchJson(`https://air-quality-api.open-meteo.com/v1/air-quality?${airParams.toString()}`),
    ]);

    const sourceErrors: string[] = [];
    const getSourceData = <T,>(result: PromiseSettledResult<unknown>, source: string): T | null => {
        if (result.status === 'fulfilled') return result.value as T;
        console.warn(`${source} site data is unavailable:`, result.reason);
        sourceErrors.push(source);
        return null;
    };
    const soilData = getSourceData<SoilGridsResponse>(soilResult, 'SoilGrids');
    const weather = getSourceData<OpenMeteoResponse>(weatherResult, 'Open-Meteo weather');
    const air = getSourceData<OpenMeteoResponse>(airResult, 'Open-Meteo air quality');

    const phRaw = getSoilLayerValue(soilData, 'phh2o');
    const clayRaw = getSoilLayerValue(soilData, 'clay');
    const siltRaw = getSoilLayerValue(soilData, 'silt');
    const sandRaw = getSoilLayerValue(soilData, 'sand');
    const phEstimate = phRaw === undefined ? undefined : Number((phRaw / 10).toFixed(2));
    const clayPercent = clayRaw === undefined ? undefined : Number((clayRaw / 10).toFixed(1));
    const siltPercent = siltRaw === undefined ? undefined : Number((siltRaw / 10).toFixed(1));
    const sandPercent = sandRaw === undefined ? undefined : Number((sandRaw / 10).toFixed(1));
    const hasSoilData = phEstimate !== undefined || clayPercent !== undefined || siltPercent !== undefined || sandPercent !== undefined;
    const soilSummary = hasSoilData
        ? `SoilGrids 0–5 cm estimate${phEstimate !== undefined ? `; pH ${phEstimate}` : ''}${clayPercent !== undefined ? `; clay ${clayPercent}%` : ''}${siltPercent !== undefined ? `; silt ${siltPercent}%` : ''}${sandPercent !== undefined ? `; sand ${sandPercent}%` : ''}. SoilGrids is a regional model, not a site survey.`
        : isNearManjhawali(coords)
            ? 'Regional assumption from the supplied project brief: Faridabad–Yamuna alluvial belt, with possible silty-clayey alluvium, neutral-to-moderately alkaline pH, and seasonal flood/water-table sensitivity. This is not parcel-specific; verify with SIT-206/SIT-207, a local soil test, and borelog.'
            : 'SoilGrids data is unavailable for this request. A local soil test and borelog are needed; drainage and flood risk are unverified.';

    const weatherCurrent = weather?.current;
    const weatherHourly = weather?.hourly;
    const weatherDaily = weather?.daily;
    const windSpeedMs = getNumber(weatherCurrent, 'wind_speed_10m');
    const windDirectionDeg = getNumber(weatherCurrent, 'wind_direction_10m');
    const windGustMs = getNumber(weatherCurrent, 'wind_gusts_10m');
    const ghiWm2 = getNumber(weatherCurrent, 'shortwave_radiation');
    const currentTime = getNumber(weatherCurrent, 'time') ?? Date.now() / 1000;
    const dailyTimes = Array.isArray(weatherDaily?.time) ? weatherDaily.time : [];
    const dayIndex = dailyTimes.findIndex((time, index) => {
        const start = typeof time === 'number' ? time : Date.parse(String(time)) / 1000;
        const nextTime = dailyTimes[index + 1];
        const end = typeof nextTime === 'number' ? nextTime : nextTime === undefined ? start + 86400 : Date.parse(String(nextTime)) / 1000;
        return currentTime >= start && currentTime < end;
    });
    const currentDayIndex = dayIndex >= 0 ? dayIndex : 0;
    const getDailyValue = (key: string): unknown => {
        const values = weatherDaily?.[key];
        return Array.isArray(values) ? values[currentDayIndex] : undefined;
    };
    const dailyGhiRaw = getDailyValue('shortwave_radiation_sum');
    const dailyGhiMJm2 = typeof dailyGhiRaw === 'number' && Number.isFinite(dailyGhiRaw) ? dailyGhiRaw : undefined;
    const hourlyWindSpeeds = getSeriesLastHours(weatherHourly?.time, weatherHourly?.wind_speed_10m, 24);
    const calmHourPercent = hourlyWindSpeeds.length
        ? Math.round(hourlyWindSpeeds.filter(speed => speed < 1.5).length / hourlyWindSpeeds.length * 100)
        : undefined;
    const sunriseRaw = getDailyValue('sunrise');
    const sunsetRaw = getDailyValue('sunset');
    const siteUtcOffset = weather?.utc_offset_seconds || 0;
    const toSiteTime = (value: unknown): string | undefined => {
        if (typeof value === 'number') {
            return new Date((value + siteUtcOffset) * 1000).toISOString().slice(11, 16);
        }
        return typeof value === 'string' ? value : undefined;
    };
    const sunrise = toSiteTime(sunriseRaw);
    const sunset = toSiteTime(sunsetRaw);
    const hasWeatherData = windSpeedMs !== undefined ||
        windDirectionDeg !== undefined ||
        ghiWm2 !== undefined ||
        dailyGhiMJm2 !== undefined ||
        sunrise !== undefined ||
        sunset !== undefined;
    if (weatherResult.status === 'fulfilled' && !hasWeatherData) {
        sourceErrors.push('Open-Meteo weather (no requested values)');
    }

    const airCurrent = air?.current;
    const airHourly = air?.hourly;
    const aqiHourly = getSeriesLastHours(airHourly?.time, airHourly?.us_aqi, 24);
    const aqiLast7Days = getSeriesLastHours(airHourly?.time, airHourly?.us_aqi, 168);
    const usAqi = getNumber(airCurrent, 'us_aqi') ?? aqiHourly[aqiHourly.length - 1];
    const pm25 = getNumber(airCurrent, 'pm2_5');
    const pm10 = getNumber(airCurrent, 'pm10');
    const no2 = getNumber(airCurrent, 'nitrogen_dioxide');
    const o3 = getNumber(airCurrent, 'ozone');
    const hasAirData = usAqi !== undefined || pm25 !== undefined || pm10 !== undefined || no2 !== undefined || o3 !== undefined;
    if (airResult.status === 'fulfilled' && !hasAirData) {
        sourceErrors.push('Open-Meteo air quality (no requested values)');
    }
    if (soilResult.status === 'fulfilled' && !hasSoilData) {
        sourceErrors.push('SoilGrids (no requested values)');
    }
    const aqiCategory: SiteAnalysis['aqi']['category'] = usAqi === undefined
        ? 'Unavailable'
        : usAqi <= 50 ? 'Good'
            : usAqi <= 100 ? 'Moderate'
                : usAqi <= 150 ? 'USG'
                    : usAqi <= 200 ? 'Unhealthy'
                        : usAqi <= 300 ? 'Very Unhealthy'
                            : 'Hazardous';

    const winterNoonAltDeg = Number((90 - Math.abs(coords.lat) - 23.44).toFixed(1));
    const summerNoonAltDeg = Number((90 - Math.abs(coords.lat) + 23.44).toFixed(1));
    const ecological = usAqi === undefined
        ? null
        : Math.max(5, Math.min(100, 100 - Math.min(90, Math.round(usAqi / 5))));
    const developmentInputs: number[] = [];
    if (windSpeedMs !== undefined) developmentInputs.push(windSpeedMs < 1.2 ? 60 : 75);
    if (dailyGhiMJm2 !== undefined) developmentInputs.push(Math.max(0, Math.min(100, Math.round(dailyGhiMJm2 / 25 * 100))));
    const development = developmentInputs.length
        ? Math.round(developmentInputs.reduce((sum, score) => sum + score, 0) / developmentInputs.length)
        : null;

    const soil: SiteAnalysis['soil'] = {
        provenance: hasSoilData ? 'API_ESTIMATE' : isNearManjhawali(coords) ? 'REGIONAL_ASSUMPTION' : 'MISSING_DATA',
        source: hasSoilData ? 'SoilGrids (ISRIC), 0–5 cm' : isNearManjhawali(coords) ? 'User-provided regional context' : 'SoilGrids unavailable',
        summary: soilSummary,
        phEstimate,
        clayPercent,
        siltPercent,
        sandPercent,
        drainageRisk: hasSoilData ? 'unknown' : isNearManjhawali(coords) ? 'moderate' : 'unknown',
    };
    const sunPath: SiteAnalysis['sunPath'] = {
        provenance: hasWeatherData ? 'API_ESTIMATE' : 'COMPUTED',
        sunrise,
        sunset,
        winterNoonAltDeg,
        summerNoonAltDeg,
        ghiWm2,
        dailyGhiMJm2,
    };
    const wind: SiteAnalysis['wind'] = {
        provenance: windSpeedMs !== undefined ? 'API_ESTIMATE' : 'MISSING_DATA',
        speedMs: windSpeedMs,
        gustMs: windGustMs,
        directionDeg: windDirectionDeg,
        calmHourPercent,
        stagnationFlag: calmHourPercent !== undefined ? calmHourPercent >= 50 : undefined,
    };
    const aqi: SiteAnalysis['aqi'] = {
        provenance: usAqi !== undefined ? 'API_ESTIMATE' : 'MISSING_DATA',
        usAqi,
        pm25,
        pm10,
        no2,
        o3,
        category: aqiCategory,
        hourlyAqi: aqiHourly,
        peak24h: aqiHourly.length ? Math.max(...aqiHourly) : undefined,
        peak7d: aqiLast7Days.length ? Math.max(...aqiLast7Days) : undefined,
        ventilationRisk: (usAqi !== undefined && usAqi > 100) || (pm25 !== undefined && pm25 > 35.4),
    };
    const availableScores = [ecological, development].filter((score): score is number => score !== null);

    return {
        coords,
        fetchedAtIso: new Date().toISOString(),
        soil,
        sunPath,
        wind,
        aqi,
        scores: {
            ecological,
            development,
            overall: availableScores.length
                ? Math.round(availableScores.reduce((sum, score) => sum + score, 0) / availableScores.length)
                : null,
        },
        sourceErrors,
    };
}

function formatSiteTime(value: string | undefined): string {
    if (!value) return 'Unavailable';
    if (/^\d{2}:\d{2}$/.test(value)) return value;
    const date = new Date(typeof value === 'number' ? value * 1000 : value);
    return Number.isNaN(date.getTime())
        ? value
        : date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function setProvenanceBadge(element: HTMLElement | null, provenance: DataProvenance) {
    if (!element) return;
    element.textContent = provenance;
    element.className = `provenance-badge provenance-${provenance.toLowerCase().replace('_', '-')}`;
}

function drawSunPath(latitude: number) {
    const winterArc = sunPathChartEl?.querySelector('#sun-winter-arc');
    const summerArc = sunPathChartEl?.querySelector('#sun-summer-arc');
    if (!winterArc || !summerArc) return;

    const winterAltitude = Math.max(0, Math.min(90, 90 - Math.abs(latitude) - 23.44));
    const summerAltitude = Math.max(0, Math.min(90, 90 - Math.abs(latitude) + 23.44));
    const makeArc = (altitude: number) => Array.from({ length: 41 }, (_, index) => {
        const progress = index / 40;
        const x = 10 + progress * 200;
        const y = 90 - Math.sin(Math.PI * progress) * altitude / 90 * 78;
        return `${x.toFixed(1)},${y.toFixed(1)}`;
    }).join(' ');

    winterArc.setAttribute('points', makeArc(winterAltitude));
    summerArc.setAttribute('points', makeArc(summerAltitude));
}

function drawAqiSparkline(values: number[]) {
    if (!aqiSparklineEl) return;
    const line = aqiSparklineEl.querySelector('#aqi-sparkline-line');
    if (!line) return;
    if (!values.length) {
        line.setAttribute('points', '');
        return;
    }

    const minValue = Math.min(...values);
    const maxValue = Math.max(...values);
    const range = Math.max(1, maxValue - minValue);
    const points = values.map((value, index) => {
        const x = values.length === 1 ? 110 : index / (values.length - 1) * 200 + 10;
        const y = 58 - (value - minValue) / range * 46;
        return `${x.toFixed(1)},${y.toFixed(1)}`;
    });
    line.setAttribute('points', points.join(' '));
}

function renderSiteAnalysis(analysis: SiteAnalysis | null, statusText?: string) {
    const coords = analysis?.coords || activeCoords;
    if (siteAnalysisCoordinatesEl) {
        siteAnalysisCoordinatesEl.textContent = coords
            ? `Active site: ${coords.lat.toFixed(5)}, ${coords.lng.toFixed(5)}`
            : 'Active site: not set';
    }

    if (siteAnalysisStatusEl && statusText) siteAnalysisStatusEl.textContent = statusText;
    if (soilBaselineValueEl) {
        soilBaselineValueEl.textContent = analysis
            ? `${analysis.soil.summary} Drainage/flood risk: ${analysis.soil.drainageRisk}.`
            : 'No site data yet. Soil and drainage remain unverified.';
    }
    setProvenanceBadge(soilBaselineProvenanceEl, analysis?.soil.provenance || 'MISSING_DATA');

    if (sunBaselineValueEl) {
        sunBaselineValueEl.textContent = analysis
            ? `Sunrise ${formatSiteTime(analysis.sunPath.sunrise)}; sunset ${formatSiteTime(analysis.sunPath.sunset)}. Low/high-season noon altitude ${analysis.sunPath.winterNoonAltDeg}° / ${analysis.sunPath.summerNoonAltDeg}°; GHI ${analysis.sunPath.ghiWm2 === undefined ? 'unavailable' : `${analysis.sunPath.ghiWm2} W/m²`}${analysis.sunPath.dailyGhiMJm2 === undefined ? '' : `; daily ${analysis.sunPath.dailyGhiMJm2.toFixed(1)} MJ/m²`}.`
            : 'Solar altitude arc will appear when site coordinates are set.';
    }
    setProvenanceBadge(sunBaselineProvenanceEl, analysis?.sunPath.provenance || (coords ? 'COMPUTED' : 'MISSING_DATA'));
    if (coords) drawSunPath(coords.lat);

    if (windBaselineValueEl) {
        windBaselineValueEl.textContent = analysis
            ? `Speed ${analysis.wind.speedMs === undefined ? 'unavailable' : `${analysis.wind.speedMs.toFixed(1)} m/s`}; gust ${analysis.wind.gustMs === undefined ? 'unavailable' : `${analysis.wind.gustMs.toFixed(1)} m/s`}; from ${analysis.wind.directionDeg === undefined ? 'unavailable' : `${Math.round(analysis.wind.directionDeg)}°`}; calm hours (<1.5 m/s) ${analysis.wind.calmHourPercent === undefined ? 'unavailable' : `${analysis.wind.calmHourPercent}%`}.`
            : 'Wind speed, direction, gusts, and calm-hour share will appear after analysis.';
    }
    setProvenanceBadge(windBaselineProvenanceEl, analysis?.wind.provenance || 'MISSING_DATA');
    if (windCompassArrowEl) {
        windCompassArrowEl.style.transform = `rotate(${analysis?.wind.directionDeg ?? 0}deg)`;
        windCompassArrowEl.setAttribute('aria-label', analysis?.wind.directionDeg === undefined
            ? 'Wind direction unavailable'
            : `Wind direction from ${Math.round(analysis.wind.directionDeg)} degrees`);
    }
    if (siteWindArrowElement && siteWindOverlay) {
        const arrow = siteWindArrowElement.firstElementChild as HTMLElement | null;
        const direction = analysis?.wind.directionDeg;
        if (coords && direction !== undefined) {
            siteWindOverlay.setPosition(fromLonLat([coords.lng, coords.lat]));
            if (arrow) arrow.style.transform = `rotate(${direction}deg)`;
            siteWindArrowElement.classList.remove('hidden');
        } else {
            siteWindArrowElement.classList.add('hidden');
        }
    }

    if (aqiBaselineValueEl) {
        aqiBaselineValueEl.textContent = analysis
            ? `US AQI ${analysis.aqi.usAqi === undefined ? 'unavailable' : Math.round(analysis.aqi.usAqi)} (${analysis.aqi.category}); PM2.5 ${analysis.aqi.pm25 === undefined ? 'unavailable' : `${analysis.aqi.pm25.toFixed(1)} µg/m³`}; PM10 ${analysis.aqi.pm10 === undefined ? 'unavailable' : `${analysis.aqi.pm10.toFixed(1)} µg/m³`}; NO₂ ${analysis.aqi.no2 === undefined ? 'unavailable' : `${analysis.aqi.no2.toFixed(1)} µg/m³`}; O₃ ${analysis.aqi.o3 === undefined ? 'unavailable' : `${analysis.aqi.o3.toFixed(1)} µg/m³`}; 24h/7d peak ${analysis.aqi.peak24h === undefined ? 'unavailable' : Math.round(analysis.aqi.peak24h)} / ${analysis.aqi.peak7d === undefined ? 'unavailable' : Math.round(analysis.aqi.peak7d)}; ventilation risk ${analysis.aqi.ventilationRisk ? 'elevated' : analysis.aqi.usAqi === undefined ? 'unknown' : 'not flagged'}.`
            : 'AQI and particulate readings will appear after analysis.';
    }
    setProvenanceBadge(aqiBaselineProvenanceEl, analysis?.aqi.provenance || 'MISSING_DATA');
    drawAqiSparkline(analysis?.aqi.hourlyAqi || []);

    if (siteScoreBreakdownEl) {
        if (!analysis) {
            siteScoreBreakdownEl.textContent = 'Site indicators are not included until their source data is available.';
        } else {
            const ecological = analysis.scores.ecological === null ? 'unavailable' : `${analysis.scores.ecological}/100`;
            const development = analysis.scores.development === null ? 'unavailable' : `${analysis.scores.development}/100`;
            const overall = analysis.scores.overall === null ? 'unavailable' : `${analysis.scores.overall}/100`;
            siteScoreBreakdownEl.textContent = `Site indicators: ecological ${ecological} (AQI-based); development ${development} (available wind and daily solar); combined site indicator ${overall}. Soil is shown as a source estimate and is not scored because drainage class is unavailable. Missing source data is excluded, not treated as zero.`;
        }
    }
}

function setActiveCoordinates(coords: SiteCoordinates | null, statusText: string) {
    activeCoords = coords;
    siteAnalysis = null;
    siteAnalysisRequestId++;
    renderSiteAnalysis(null, statusText);

    const markerSource = markerLayer?.getSource();
    markerSource?.clear();
    if (coords) {
        const mapCoords = fromLonLat([coords.lng, coords.lat]);
        olMap?.getView().animate({ center: mapCoords, zoom: 15, duration: 900 });
        markerSource?.addFeature(new Feature(new Point(mapCoords)));
    }
    updateFeatureList();
    updateSustainabilityScore();
}

function recordActiveSiteOnFeature(feature: Feature<Polygon | LineString | Point>) {
    if (activeCoords) feature.set('siteCoords', { ...activeCoords });
}

function getFeatureDistanceFromActiveSiteKm(feature: Feature<Polygon | LineString | Point>): number | null {
    if (!activeCoords) return null;
    const geometry = feature.getGeometry();
    if (!geometry) return null;

    const extent = geometry.getExtent();
    const [featureLng, featureLat] = toLonLat([
        (extent[0] + extent[2]) / 2,
        (extent[1] + extent[3]) / 2,
    ]);
    return distanceBetweenCoordinatesKm(activeCoords, { lat: featureLat, lng: featureLng });
}

function handleLocationInputChange() {
    if (!landLocationInput) return;
    const location = landLocationInput.value.trim();
    if (!location) {
        setActiveCoordinates(null, 'Enter coordinates or an address to set the active site.');
        return;
    }

    try {
        const coords = parseCoordinates(location);
        setActiveCoordinates(
            coords,
            coords
                ? 'Coordinates set and map centered. Select Analyze Site to fetch soil, weather, and air-quality estimates.'
                : 'Address entered. Select Analyze Site to locate it and fetch public environmental estimates.'
        );
    } catch (error) {
        setActiveCoordinates(null, error instanceof Error ? error.message : 'Enter valid site coordinates.');
    }
}

async function handleAnalyzeSite() {
    if (!landLocationInput || !soilTypeOutput) return;
    const location = landLocationInput.value.trim();
    if (!location) {
        const message = 'Enter coordinates or an address first.';
        soilTypeOutput.textContent = message;
        if (siteAnalysisStatusEl) siteAnalysisStatusEl.textContent = message;
        return;
    }

    const originalButtonText = getSoilTypeBtn?.textContent || 'Analyze Site';
    if (getSoilTypeBtn) {
        getSoilTypeBtn.disabled = true;
        getSoilTypeBtn.innerHTML = '<div class="spinner-dark"></div>';
    }
    soilTypeOutput.classList.remove('has-data');
    soilTypeOutput.textContent = 'Locating site and retrieving public data...';

    let activeRequestId = ++siteAnalysisRequestId;
    try {
        const coords = parseCoordinates(location) || await geocodeLocation(location);
        if (activeRequestId !== siteAnalysisRequestId) return;

        setActiveCoordinates(coords, 'Fetching SoilGrids, Open-Meteo weather, and Open-Meteo air-quality data...');
        activeRequestId = siteAnalysisRequestId;
        const analysis = await generateSiteAnalysis(coords);
        if (activeRequestId !== siteAnalysisRequestId) return;

        siteAnalysis = analysis;
        const updateStatus = analysis.sourceErrors.length
            ? `Updated ${new Date(analysis.fetchedAtIso).toLocaleString()}. Some sources are unavailable: ${analysis.sourceErrors.join(', ')}; missing fields are labeled.`
            : `Updated ${new Date(analysis.fetchedAtIso).toLocaleString()}. Values are public API estimates, not verified site measurements.`;
        renderSiteAnalysis(analysis, updateStatus);
        soilTypeOutput.textContent = analysis.soil.summary;
        soilTypeOutput.classList.toggle('has-data', analysis.soil.provenance === 'API_ESTIMATE');
        updateFeatureList();
        updateSustainabilityScore();
    } catch (error) {
        if (activeRequestId !== siteAnalysisRequestId) return;
        const message = error instanceof Error ? error.message : 'Could not locate or analyze this site.';
        console.error('Site analysis failed:', error);
        setActiveCoordinates(null, message);
        soilTypeOutput.textContent = message;
    } finally {
        if (getSoilTypeBtn) {
            getSoilTypeBtn.disabled = false;
            getSoilTypeBtn.textContent = originalButtonText;
        }
    }
}

const landUseData = [
    {
        type: 'Agricultural Land',
        categories: [
            { name: 'Farming (Crop Production)', examples: ['Cereal crops (wheat, rice)', 'cash crops (cotton, sugarcane)', 'pulses', 'oilseeds'] },
            { name: 'Horticulture', examples: ['Fruits (mango, apple)', 'vegetables (tomato, spinach)', 'floriculture'] },
            { name: 'Plantation', examples: ['Tea, coffee, rubber, spices', 'palm oil'] },
            { name: 'Organic Farming', examples: ['Natural compost-based crop cultivation'] },
            { name: 'Integrated Farming', examples: ['Crop-livestock integration', 'aquaponics'] },
            { name: 'Permaculture', examples: ['Forest farming', 'companion planting', 'regenerative systems'] },
            { name: 'Seed Farm / Nursery', examples: ['Commercial seed production', 'sapling nurseries'] }
        ]
    },
    {
        type: 'Pasture / Grazing Land',
        categories: [
            { name: 'Animal Husbandry', examples: ['Cattle farming', 'goat/sheep rearing', 'poultry', 'piggery'] },
            { name: 'Dairy Farming', examples: ['Milk production farms', 'cooperatives'] },
            { name: 'Ranching', examples: ['Open grazing systems', 'rotational grazing'] }
        ]
    },
    {
        type: 'Forest Land',
        categories: [
            { name: 'Natural Forest', examples: ['Conservation zones', 'bio-reserves'] },
            { name: 'Managed / Planted Forest', examples: ['Timber plantations', 'bamboo groves'] },
            { name: 'Agroforestry', examples: ['Tree-based agriculture with crops/animals'] },
            { name: 'Carbon Sink Zones', examples: ['Reforestation for carbon offset'] },
            { name: 'Sacred Groves', examples: ['Community-protected biodiversity zones'] }
        ]
    },
    {
        type: 'Wetland / Marshland / Riparian Zones',
        categories: [
            { name: 'Aquaculture', examples: ['Fish farming', 'prawn/shrimp cultivation'] },
            { name: 'Wetland Conservation', examples: ['Bird sanctuaries', 'mangrove protection'] },
            { name: 'Water Harvesting', examples: ['Percolation tanks', 'check dams'] },
            { name: 'Flood Buffer Zones', examples: ['Urban resilience zones', 'sponge cities'] }
        ]
    },
    {
        type: 'Barren / Wasteland / Rocky Land',
        categories: [
            { name: 'Renewable Energy', examples: ['Solar farms', 'wind turbine installations'] },
            { name: 'Land Reclamation', examples: ['Soil regeneration', 'afforestation projects'] },
            { name: 'Quarry / Mining', examples: ['Stone, gravel, clay, sand extraction'] }
        ]
    },
    {
        type: 'Hilly / Undulating Land',
        categories: [
            { name: 'Terrace Farming', examples: ['Step cultivation of rice, tea'] },
            { name: 'Eco-tourism', examples: ['Trekking trails', 'nature resorts'] },
            { name: 'Orchard', examples: ['Apple, orange, pomegranate plantations'] },
            { name: 'Conservation Zone', examples: ['Watershed management', 'erosion control'] }
        ]
    },
    {
        type: 'Coastal Land',
        categories: [
            { name: 'Salt Pans', examples: ['Sea salt production'] },
            { name: 'Marine Aquaculture', examples: ['Fish cages', 'seaweed farming'] },
            { name: 'Beach Tourism', examples: ['Resorts', 'water sports'] },
            { name: 'Mangrove Buffer', examples: ['Cyclone mitigation', 'biodiversity zone'] }
        ]
    },
    {
        type: 'Urban / Developed Land',
        categories: [
            { name: 'Residential', examples: ['Housing (detached, apartments, gated communities)'] },
            { name: 'Commercial', examples: ['Offices, malls, shops, showrooms'] },
            { name: 'Industrial', examples: ['Manufacturing zones, SEZs, logistics hubs'] },
            { name: 'Institutional', examples: ['Schools, colleges, universities, research centers'] },
            { name: 'Public Utilities', examples: ['Water tanks, electrical substations, sewerage'] },
            { name: 'Transportation', examples: ['Roads, railways, metro, airports'] },
            { name: 'Recreational', examples: ['Parks, sports complexes, theatres'] },
            { name: 'Mixed-use', examples: ['Live-work-play developments', 'townships'] }
        ]
    },
    {
        type: 'Rural / Semi-Urban Land',
        categories: [
            { name: 'Village Settlement', examples: ['Individual homes, panchayat centers'] },
            { name: 'Rural Enterprises', examples: ['Agro-processing, small-scale manufacturing'] },
            { name: 'Weekly Markets / Haats', examples: ['Rural economic exchange hubs'] },
            { name: 'Common Land', examples: ['Community grazing, playgrounds, burial grounds'] }
        ]
    },
    {
        type: 'Religious / Cultural Land',
        categories: [
            { name: 'Sacred Land', examples: ['Temples, mosques, churches, shrines'] },
            { name: 'Pilgrimage Sites', examples: ['Ashrams, religious towns (e.g., Varanasi)'] },
            { name: 'Heritage Zones', examples: ['Archaeological ruins, cultural landscapes'] }
        ]
    },
    {
        type: 'Water Bodies',
        categories: [
            { name: 'Reservoirs / Lakes', examples: ['Irrigation, hydro storage, drinking water'] },
            { name: 'Canals / Irrigation Channels', examples: ['Agriculture, navigation'] },
            { name: 'Rivers', examples: ['Ecosystem, drinking, sacred rituals'] },
            { name: 'Ponds / Tanks', examples: ['Livelihood fishing, community water source'] }
        ]
    },
    {
        type: 'Brownfield / Redevelopment Zones',
        categories: [
            { name: 'Slum Upgradation', examples: ['In-situ rehabilitation'] },
            { name: 'Urban Renewal', examples: ['Smart city projects, metro rail corridors'] },
            { name: 'Industrial Redevelopment', examples: ['From closed factories to business parks'] }
        ]
    },
    {
        type: 'Special Use Zones',
        categories: [
            { name: 'Military Land', examples: ['Cantonments, firing ranges'] },
            { name: 'Protected Areas', examples: ['National parks, wildlife sanctuaries'] },
            { name: 'Buffer Zones', examples: ['Around sensitive installations'] },
            { name: 'Airports/Ports', examples: ['Regulated zones with height restrictions'] }
        ]
    }
];


function populateLandClassificationDropdowns() {
    if (!landTypeSelect || !useCaseCategorySelect || !exampleSelect) return;

    // Populate Land Type
    landUseData.forEach(land => {
        const option = document.createElement('option');
        option.value = land.type;
        option.textContent = land.type;
        landTypeSelect.appendChild(option);
    });

    // Event listener for Land Type change
    landTypeSelect.addEventListener('change', () => {
        const selectedType = landTypeSelect.value;
        const landData = landUseData.find(l => l.type === selectedType);

        // Reset and populate Use Case Category
        useCaseCategorySelect.innerHTML = '<option value="" disabled selected>Select category...</option>';
        exampleSelect.innerHTML = '<option value="" disabled selected>Select example...</option>';
        useCaseCategorySelect.disabled = true;
        exampleSelect.disabled = true;

        if (landData) {
            landData.categories.forEach(category => {
                const option = document.createElement('option');
                option.value = category.name;
                option.textContent = category.name;
                useCaseCategorySelect.appendChild(option);
            });
            useCaseCategorySelect.disabled = false;
        }
         updateGenerateBlueprintButtonState();
    });

    // Event listener for Use Case Category change
    useCaseCategorySelect.addEventListener('change', () => {
        const selectedType = landTypeSelect.value;
        const selectedCategory = useCaseCategorySelect.value;
        const landData = landUseData.find(l => l.type === selectedType);
        const categoryData = landData?.categories.find(c => c.name === selectedCategory);

        // Reset and populate Example
        exampleSelect.innerHTML = '<option value="" disabled selected>Select example...</option>';
        exampleSelect.disabled = true;

        if (categoryData) {
            categoryData.examples.forEach(example => {
                const option = document.createElement('option');
                option.value = example;
                option.textContent = example;
                exampleSelect.appendChild(option);
            });
            exampleSelect.disabled = false;
        }
         updateGenerateBlueprintButtonState();
    });

     exampleSelect.addEventListener('change', updateGenerateBlueprintButtonState);
}



/**
 * Activates a drawing tool on the map.
 * @param {string} tool - The main tool category ('Polygon', 'LineString', 'Point').
 * @param {string} subTool - The specific tool ID (e.g., 'PropertyBoundary').
 */
function activateDrawTool(subToolId: string) {
    if (!olMap || !drawSource) return;

    // Remove any existing draw or measure interaction first
    deactivateAllInteractions();

    const definition = findFeatureDefinition(subToolId);
    if (!definition) {
        console.error(`Cannot activate draw tool: No definition for ${subToolId}`);
        return;
    }

    activePrimaryToolCategory = definition.baseGeoType;
    activeSecondaryTool = subToolId;

    const options: DrawOptions = {
        source: drawSource,
        type: definition.baseGeoType,
        style: new Style({ // Style for during the drawing process
            fill: new Fill({ color: 'rgba(255, 255, 255, 0.4)' }),
            stroke: new Stroke({ color: '#ffcc33', width: 4, lineDash: [8, 8] }),
            image: new CircleStyle({
                radius: 7,
                fill: new Fill({ color: 'rgba(255, 255, 255, 0.4)' }),
                stroke: new Stroke({ color: '#ffcc33', width: 2 }),
            }),
        }),
    };

    currentDrawInteraction = new Draw(options);
    olMap.addInteraction(currentDrawInteraction);

    currentDrawInteraction.on('drawstart', (evt: DrawEvent) => {
        sketch = evt.feature;
    });

    currentDrawInteraction.on('drawend', (event: DrawEvent) => {
        const feature = event.feature as Feature<Polygon | LineString | Point>;

        // Finalize feature properties before adding to history
        const featureId = ++featureIdCounter;
        const styleInfo = createFeatureStyleInfo(subToolId); // Get or create style

        feature.set('featureId', featureId);
        feature.set('featureType', activePrimaryToolCategory);
        feature.set('toolSubType', subToolId);
        recordActiveSiteOnFeature(feature);
        feature.setStyle(styleInfo.style); // Set the final style on the feature

        // We already have the feature in the drawSource from the interaction,
        // so we don't need to add it again.

        // Add to undo history
        actionHistory.push({ type: 'add', features: [feature] });
        redoStack = []; // Clear redo stack on new action
        updateToolbarButtonStates();

        updateFeatureList();
        updateSustainabilityScore();

        // Automatically switch back to select tool after drawing
        activateSelectTool();
    });
}

function activateSelectTool() {
    deactivateAllInteractions();
    activePrimaryToolCategory = 'Select';
    activeSecondaryTool = null;

    if (selectInteraction) {
        selectInteraction.setActive(true);
    }
    updateFeatureLibraryUI();
}

async function handleAutoGeneratePolygon(event: MapBrowserEvent<PointerEvent>) {
    if (!olMap || !ai || !autoGeneratePlotBtn) return;
    const [lon, lat] = toLonLat(event.coordinate);

    const originalBtnContent = autoGeneratePlotBtn.innerHTML;
    autoGeneratePlotBtn.innerHTML = '<div class="spinner"></div>';
    autoGeneratePlotBtn.disabled = true;

    try {
        const prompt = `
You are an expert AI Geospatial Intelligence System named ThePlanner.Green. Your task is to generate a single, non-rectangular land parcel feature based on a given coordinate pin. You will simulate a sophisticated analysis pipeline to create a realistic feature that respects natural and man-made boundaries.

**Location Pin:**
- Latitude: ${lat}
- Longitude: ${lon}

**Your Simulated Analysis Pipeline ([ID: AIPOLYGON-ENHANCED-002]):**

1.  **Multi-Channel Feature Extraction:** From the location pin, analyze the surrounding area (approx. 250m radius). You will simulate analyzing multiple data layers:
    - **Satellite Imagery (RGB):** Detect distinct changes in land color and texture (e.g., green vegetation vs. brown soil vs. grey pavement).
    - **Vector Data (like OpenStreetMap):** Identify hard linear features like roads, highways, and paths.
    - **Vegetation Index (like NDVI):** Discern sharp edges between cultivated land/clearings and dense tree cover.

2.  **Edge Detection & Boundary Definition:** Your primary goal is to identify the most prominent "hard edges" that confine the area around the pin. These edges (roads, distinct treelines, riverbanks) act as natural boundaries for your polygon.

3.  **Boundary Stitching & Polygon Creation:** From the pin location, perform a radial scan outwards. Identify the first significant boundary feature you encounter in several key directions. Place a vertex on each of these detected boundary points. Connect these vertices to form a single, closed, non-rectangular polygon. Make sure the last coordinate is the same as the first.

4.  **Metadata Annotation:** Based on your analysis, provide descriptive metadata for the generated polygon.

**Final Output Format:**
You MUST return a single, valid JSON object that can be parsed directly. This object should contain two keys: "geometry" and "properties".
- The "geometry" value must be a valid GeoJSON \`Polygon\` coordinate array: \`[[[longitude_1, latitude_1], [longitude_2, latitude_2], ...]]]\`.
- The "properties" value must be a JSON object with the following keys:
  - \`land_type\` (string): A brief description of the land (e.g., "clearing adjacent to vegetated zone").
  - \`confidence_score\` (number): A value between 0.0 and 1.0 indicating your confidence in the boundary accuracy.
  - \`features_detected\` (array of strings): The types of boundaries you used (e.g., ["road_edge", "veg_boundary"]).

Do NOT include any other text, explanations, or markdown like \`\`\`json. Only return the raw JSON object.`;

        const response = await ai.models.generateContent({
             model: "gemini-2.5-flash-preview-04-17",
             contents: prompt,
             config: { responseMimeType: "application/json" },
        });

        let jsonString = response.text.trim();
        const fenceRegex = /^```(\w*)?\s*\n?(.*?)\n?\s*```$/s;
        const match = jsonString.match(fenceRegex);
        if (match && match[2]) {
            jsonString = match[2].trim();
        }
        
        const aiFeatureData = JSON.parse(jsonString);
        let polygonCoords = aiFeatureData.geometry;
        const properties = aiFeatureData.properties;
        
        // Robustness check: AI might return a LineString-like array instead of a Polygon array.
        if (polygonCoords && Array.isArray(polygonCoords) && polygonCoords.length > 0 && !Array.isArray(polygonCoords[0][0])) {
            console.warn("AI returned a LineString-like coordinate array for a Polygon. Wrapping it automatically.");
            polygonCoords = [polygonCoords]; // Wrap it to make it a valid Polygon
        }


        if (polygonCoords && Array.isArray(polygonCoords) && Array.isArray(polygonCoords[0]) && polygonCoords[0].length > 2) {
            const projectedCoords = polygonCoords[0].map((coord: number[]) => fromLonLat(coord));

            const newFeature = new Feature({
                geometry: new Polygon([projectedCoords])
            });
            
            const subToolId = 'AIGeneratedPlot';
            const featureId = ++featureIdCounter;
            const styleInfo = createFeatureStyleInfo(subToolId);

            newFeature.set('featureId', featureId);
            newFeature.set('featureType', 'Polygon');
            newFeature.set('toolSubType', subToolId);
            recordActiveSiteOnFeature(newFeature);
            newFeature.setStyle(styleInfo.style);

            // Add the new rich properties
            if (properties) {
                newFeature.set('ai_land_type', properties.land_type);
                newFeature.set('ai_confidence', properties.confidence_score);
                newFeature.set('ai_features_detected', properties.features_detected);

                // Update the generic details for the tooltip and list
                let details = `Area: ${formatArea(getArea(newFeature.getGeometry() as Polygon, { projection: GEODESIC_PROJECTION }))}`;
                if (properties.confidence_score) {
                    details += ` | AI Confidence: ${properties.confidence_score.toFixed(2)}`;
                }
                if(properties.land_type) {
                     details += ` | Type: ${properties.land_type}`
                }
                newFeature.set('featureDetails', details);
            }

            drawSource?.addFeature(newFeature);
            actionHistory.push({ type: 'add', features: [newFeature] });
            redoStack = [];
            updateToolbarButtonStates();
            updateFeatureList();
            updateSustainabilityScore();
        } else {
            throw new Error("AI response was not a valid polygon coordinate array.");
        }
    } catch (error) {
        console.error("Error generating AI polygon:", error);
        alert("The AI could not generate a plot for this location. Please try a different spot or draw the plot manually.");
    } finally {
        autoGeneratePlotBtn.innerHTML = originalBtnContent;
        autoGeneratePlotBtn.disabled = false;
        // Deactivate the tool and return to select mode
        if (olMap) {
           olMap.un('click', handleAutoGeneratePolygon as (evt: any) => void);
           olMap.getTargetElement().style.cursor = 'default';
        }
        activateSelectTool();
    }
}


function activateAIGenerateTool() {
     if (!olMap) return;
    deactivateAllInteractions();
    activePrimaryToolCategory = 'AIGenerate';
    activeSecondaryTool = 'AIGeneratedPlot';
    updateFeatureLibraryUI();
    olMap.getTargetElement().style.cursor = 'crosshair';
    olMap.once('click', handleAutoGeneratePolygon as (evt: any) => void);
}

function activateMeasureTool(type: 'LineString' | 'Polygon') {
    if (!olMap || !measureSource) return;
    deactivateAllInteractions();
    activePrimaryToolCategory = 'Measure';
    activeSecondaryTool = type;

    currentMeasureInteraction = new Draw({
        source: measureSource,
        type: type,
        style: new Style({
            fill: new Fill({
                color: 'rgba(255, 255, 255, 0.2)',
            }),
            stroke: new Stroke({
                color: 'rgba(0, 0, 0, 0.5)',
                lineDash: [10, 10],
                width: 2,
            }),
            image: new CircleStyle({
                radius: 5,
                stroke: new Stroke({
                    color: 'rgba(0, 0, 0, 0.7)',
                }),
                fill: new Fill({
                    color: 'rgba(255, 255, 255, 0.2)',
                }),
            }),
        }),
    });
    olMap.addInteraction(currentMeasureInteraction);

    createMeasureTooltip(); // Create the tooltip element

    currentMeasureInteraction.on('drawstart', (evt: DrawEvent) => {
        sketch = evt.feature;
        
        listener = sketch.getGeometry()!.on('change', (geomEvt) => {
            const geom = geomEvt.target as Geometry;
            let output: string | undefined;
            let tooltipCoord: number[] | undefined;
            if (geom instanceof Polygon) {
                output = formatArea(getArea(geom, { projection: GEODESIC_PROJECTION }));
                tooltipCoord = geom.getInteriorPoint().getCoordinates();
            } else if (geom instanceof LineString) {
                output = formatLength(getLength(geom, { projection: GEODESIC_PROJECTION }));
                tooltipCoord = geom.getLastCoordinate();
            }
            if (measureTooltipElement && measureTooltip && output && tooltipCoord) {
                measureTooltipElement.innerHTML = output;
                measureTooltip.setPosition(tooltipCoord);
            }
        });
    });

    currentMeasureInteraction.on('drawend', () => {
        if(measureTooltipElement && measureTooltip) {
            measureTooltipElement.className = 'map-tooltip measure-tooltip static'; // Style it as static
            measureTooltip.setOffset([0, -7]);
            // Unset sketch
            sketch = null;
            // Unset tooltip so that a new one can be created
            measureTooltipElement = null;
            createMeasureTooltip();
            unByKey(listener);
        }
        // After a short delay, clear the measurement and reactivate the select tool
        setTimeout(() => {
            measureSource.clear();
            document.querySelectorAll('.map-tooltip.measure-tooltip.static').forEach(el => el.remove());
            activateSelectTool();
        }, 5000); // Display result for 5 seconds
    });
}

function formatCoordinates(coords: number[][][] | number[][]) {
    // Check if it's a Polygon (3D array) or LineString (2D array)
    const points = Array.isArray(coords[0][0]) ? coords[0] : coords;
    return points.map(p => `[${p[0].toFixed(4)}, ${p[1].toFixed(4)}]`).join(', ');
}


function formatLength(length: number): string {
    if (length > 1000) {
        return `${(length / 1000).toFixed(2)} km`;
    }
    return `${length.toFixed(2)} m`;
}

function formatArea(area: number): string {
    if (area > 10000) {
        return `${(area / 10000).toFixed(2)} ha`; // Hectares
    }
    if (area > 1000000) {
        return `${(area / 1000000).toFixed(2)} sq km`; // Square Kilometers
    }
    return `${area.toFixed(2)} sq m`;
}

function createMeasureTooltip() {
    if (measureTooltipElement) {
        measureTooltipElement.parentElement?.removeChild(measureTooltipElement);
    }
    measureTooltipElement = document.createElement('div');
    measureTooltipElement.className = 'map-tooltip measure-tooltip';
    measureTooltip = new Overlay({
        element: measureTooltipElement,
        offset: [0, -15],
        positioning: 'bottom-center',
        stopEvent: false,
        insertFirst: false,
    });
    olMap?.addOverlay(measureTooltip);
}



function deactivateAllInteractions() {
    if (olMap) {
        if (currentDrawInteraction) {
            olMap.removeInteraction(currentDrawInteraction);
            currentDrawInteraction = null;
        }
        if (currentMeasureInteraction) {
            olMap.removeInteraction(currentMeasureInteraction);
            currentMeasureInteraction = null;
            measureSource.clear();
             if (measureTooltip) {
                olMap.removeOverlay(measureTooltip);
                measureTooltip = null;
            }
            if (measureTooltipElement?.parentElement) {
                measureTooltipElement.parentElement.removeChild(measureTooltipElement);
            }
            measureTooltipElement = null;
        }
        if (currentModifyInteraction) {
            finishEditingGeometry();
        }

        // Deactivate select interaction only if it's not the target tool
        if (activePrimaryToolCategory !== 'Select' && selectInteraction) {
            selectInteraction.setActive(false);
        }
         // Deactivate AI generate listener
        olMap.un('click', handleAutoGeneratePolygon as (evt: any) => void);
        olMap.getTargetElement().style.cursor = 'default';

    }
    activePrimaryToolCategory = null;
    activeSecondaryTool = null;
}

function updateToolbarButtonStates() {
    // Handle undo/redo buttons
    if (undoBtn) undoBtn.disabled = actionHistory.length === 0;
    if (redoBtn) redoBtn.disabled = redoStack.length === 0;

    // Handle buttons that depend on features being present
    const hasFeatures = drawSource ? drawSource.getFeatures().length > 0 : false;
    if (clearDrawingsBtn) clearDrawingsBtn.disabled = !hasFeatures;
    if (focusOnDrawingsBtn) focusOnDrawingsBtn.disabled = !hasFeatures;
    if (exportGeoJsonBtn) exportGeoJsonBtn.disabled = !hasFeatures;
    if (exportKmlBtn) exportKmlBtn.disabled = !hasFeatures;

    updateGenerateBlueprintButtonState();
}

function updateFeatureLibraryUI() {
    const allFeatureItems = document.querySelectorAll('.feature-item');
    allFeatureItems.forEach(item => {
        const button = item as HTMLButtonElement;
        if (button.dataset.toolId === activeSecondaryTool) {
            button.classList.add('active');
        } else {
            button.classList.remove('active');
        }
    });

    primaryToolButtons.forEach(btn => {
        if (btn.id === 'select-features-btn' && activePrimaryToolCategory === 'Select') {
            btn.classList.add('active');
        } else if (btn.id === 'measure-tools-btn' && activePrimaryToolCategory === 'Measure') {
            btn.classList.add('active');
        } else if (btn.id === 'auto-generate-plot-btn' && activePrimaryToolCategory === 'AIGenerate') {
            btn.classList.add('active');
        }
        else {
             btn.classList.remove('active');
        }
    })

    if(selectFeaturesBtn && activePrimaryToolCategory === 'Select') selectFeaturesBtn.classList.add('active');
    else if(selectFeaturesBtn) selectFeaturesBtn.classList.remove('active');

    if(measureToolsBtn && activePrimaryToolCategory === 'Measure') measureToolsBtn.classList.add('active');
    else if(measureToolsBtn) measureToolsBtn.classList.remove('active');
}

function handleUndo() {
    if (actionHistory.length === 0) return;
    const lastAction = actionHistory.pop()!;
    redoStack.push(lastAction);

    switch (lastAction.type) {
        case 'add':
            lastAction.features.forEach(feature => {
                if (drawSource?.hasFeature(feature)) {
                    drawSource.removeFeature(feature);
                }
            });
            break;
        case 'remove-one':
             lastAction.features.forEach(feature => {
                drawSource?.addFeature(feature);
            });
            break;
        case 'clear':
            lastAction.features.forEach(feature => {
                drawSource?.addFeature(feature);
            });
             if (lastAction.state) {
                featureIdCounter = lastAction.state.featureIdCounter;
                currentStyleIndex = lastAction.state.currentStyleIndex;
                featureStyleCache = lastAction.state.featureStyleCache;
                visibleFeatureTypes = lastAction.state.visibleFeatureTypes;
            }
            break;
        case 'modify':
            lastAction.features.forEach((feature, index) => {
                if (lastAction.oldGeometries && lastAction.oldGeometries[index]) {
                    feature.setGeometry(lastAction.oldGeometries[index]);
                }
            });
            break;
    }

    updateToolbarButtonStates();
    updateFeatureList();
    updateSustainabilityScore();
}

function handleRedo() {
    if (redoStack.length === 0) return;
    const nextAction = redoStack.pop()!;
    actionHistory.push(nextAction);

    switch (nextAction.type) {
        case 'add':
            nextAction.features.forEach(feature => {
                drawSource?.addFeature(feature);
            });
            break;
        case 'remove-one':
            nextAction.features.forEach(feature => {
                if (drawSource?.hasFeature(feature)) {
                    drawSource.removeFeature(feature);
                }
            });
            break;
        case 'clear':
            if(drawSource) drawSource.clear();
            break;
         case 'modify':
            nextAction.features.forEach((feature, index) => {
                if (nextAction.newGeometries && nextAction.newGeometries[index]) {
                    feature.setGeometry(nextAction.newGeometries[index]);
                }
            });
            break;
    }

    updateToolbarButtonStates();
    updateFeatureList();
    updateSustainabilityScore();
}

function handleClearDrawings() {
    if (!drawSource || drawSource.getFeatures().length === 0) return;

    if (confirm('Are you sure you want to clear all drawings? This action cannot be undone.')) {
        const allFeatures = drawSource.getFeatures();
        
        // Save state for a potential complex undo (though we disable it)
        const stateToSave = {
            featureIdCounter,
            currentStyleIndex,
            featureStyleCache: { ...featureStyleCache },
            visibleFeatureTypes: { ...visibleFeatureTypes },
        };

        // For simplicity, this clear action is final and doesn't go to undo stack in this implementation.
        // To make it undoable, push to action history:
        actionHistory.push({ type: 'clear', features: [...allFeatures], state: stateToSave });
        redoStack = []; // Clear redo stack as this is a new action

        drawSource.clear();
        featureIdCounter = 0;
        currentStyleIndex = 0;
        featureStyleCache = {};
        visibleFeatureTypes = {};
        actionHistory = [];
        redoStack = [];


        updateFeatureList();
        updateToolbarButtonStates();
        updateSustainabilityScore();
    }
}

function handleFocusOnDrawings() {
    if (!olMap || !drawSource) return;
    const extent = drawSource.getExtent();
    if (!isEmpty(extent)) {
        olMap.getView().fit(extent, {
            padding: [50, 50, 50, 50],
            duration: 1000,
        });
    }
}

function exportFeatures(format: 'GeoJSON' | 'KML') {
    if (!drawSource) return;
    const features = drawSource.getFeatures();
    if (features.length === 0) {
        alert('No features to export.');
        return;
    }

    // Clone features to reproject without modifying the original map data
    const featuresToExport = features.map(f => f.clone());
    featuresToExport.forEach(f => {
        const geometry = f.getGeometry();
        if (geometry) {
            geometry.transform(MAP_PROJECTION, GEODESIC_PROJECTION); // Transform to standard Lat/Lon
        }
    });

    let data;
    let mimeType;
    let fileExtension;

    if (format === 'GeoJSON') {
        const geojsonFormat = new GeoJSON();
        data = geojsonFormat.writeFeatures(featuresToExport, {
            featureProjection: GEODESIC_PROJECTION,
            dataProjection: GEODESIC_PROJECTION
        });
        mimeType = 'application/json';
        fileExtension = 'geojson';
    } else { // KML
        const kmlFormat = new KML({
            extractStyles: true,
            writeStyles: true,
        });
        data = kmlFormat.writeFeatures(featuresToExport, {
            featureProjection: GEODESIC_PROJECTION,
            dataProjection: GEODESIC_PROJECTION
        });
        mimeType = 'application/vnd.google-earth.kml+xml';
        fileExtension = 'kml';
    }

    const blob = new Blob([data], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `the-planner-green-export.${fileExtension}`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
}

function handleSaveSession() {
    if (!drawSource) return;

    try {
        const features = drawSource.getFeatures();
        const geojson = new GeoJSON();
        // We save in the map's projection, not WGS84, to avoid reprojecting on load
        const featuresAsGeoJSON = geojson.writeFeaturesObject(features);

        const sessionData = {
            features: featuresAsGeoJSON,
            featureIdCounter,
            currentStyleIndex,
            featureStyleCache,
            visibleFeatureTypes,
            activeCoords,
            site_env_json: siteAnalysis,
            // Also save form state
            setupState: {
                persona: projectPersonaSelect?.value,
                location: landLocationInput?.value,
                purpose: definePurposeSelect?.value,
                sustainabilityGoal: sustainabilityGoalSelect?.value,
                landType: landTypeSelect?.value,
                useCaseCategory: useCaseCategorySelect?.value,
                example: exampleSelect?.value,
            }
        };

        localStorage.setItem('thePlannerGreenSession', JSON.stringify(sessionData));
        alert('Session saved successfully to your browser\'s local storage.');
    } catch (e) {
        console.error("Error saving session:", e);
        alert('Could not save session. Your browser\'s local storage might be full or disabled.');
    }
}

function loadSession() {
    const savedSession = localStorage.getItem('thePlannerGreenSession');
    if (savedSession) {
        try {
            const sessionData = JSON.parse(savedSession);
            const geojson = new GeoJSON();
            const features = geojson.readFeatures(sessionData.features) as Feature<Polygon | LineString | Point>[];
            
            // Restore drawing state
            featureIdCounter = sessionData.featureIdCounter || 0;
            currentStyleIndex = sessionData.currentStyleIndex || 0;
            featureStyleCache = sessionData.featureStyleCache || {};
            visibleFeatureTypes = sessionData.visibleFeatureTypes || {};

            // Ensure all feature types are visible by default if not specified
             featureLibrary.forEach(cat => cat.features.forEach(def => {
                if (visibleFeatureTypes[def.id] === undefined) {
                    visibleFeatureTypes[def.id] = true;
                }
            }));


            // Re-apply styles from the cache. The style itself is not serialized,
            // so we must recreate it from the stored info.
            Object.keys(featureStyleCache).forEach(subToolId => {
                 const styleInfo = featureStyleCache[subToolId];
                 const definition = findFeatureDefinition(subToolId);
                 if (definition && styleInfo) {
                     styleInfo.style = createStyleFromInfo(definition, { fill: styleInfo.fillColor, stroke: styleInfo.strokeColor });
                 }
            });


            drawSource?.addFeatures(features);
            
            // Restore form state
            const { setupState } = sessionData;
            if (setupState) {
                if (projectPersonaSelect) projectPersonaSelect.value = setupState.persona || 'Land Owner';
                if (landLocationInput) landLocationInput.value = setupState.location || '';
                if (definePurposeSelect) definePurposeSelect.value = setupState.purpose || '';
                if (sustainabilityGoalSelect) sustainabilityGoalSelect.value = setupState.sustainabilityGoal || '';
                
                if (landTypeSelect && setupState.landType) {
                    landTypeSelect.value = setupState.landType;
                    // Manually trigger change to populate downstream selects
                    landTypeSelect.dispatchEvent(new Event('change'));
                    if (useCaseCategorySelect && setupState.useCaseCategory) {
                        useCaseCategorySelect.value = setupState.useCaseCategory;
                         useCaseCategorySelect.dispatchEvent(new Event('change'));
                        if (exampleSelect && setupState.example) {
                            exampleSelect.value = setupState.example;
                        }
                    }
                }
            }

            const restoredCoords = isSiteCoordinates(sessionData.activeCoords) ? sessionData.activeCoords : null;
            const locationCoords = parseCoordinates(setupState?.location || '');
            const activeSite = restoredCoords || locationCoords;
            setActiveCoordinates(activeSite, activeSite
                ? 'Restored the saved active site. Re-run Analyze Site to refresh public data.'
                : 'Set a site location and select Analyze Site to fetch public environmental estimates.');
            const restoredAnalysis = sessionData.site_env_json as SiteAnalysis | null;
            if (
                restoredAnalysis &&
                activeSite &&
                isSiteCoordinates(restoredAnalysis.coords) &&
                Math.abs(restoredAnalysis.coords.lat - activeSite.lat) < 0.00001 &&
                Math.abs(restoredAnalysis.coords.lng - activeSite.lng) < 0.00001
            ) {
                siteAnalysis = restoredAnalysis;
                renderSiteAnalysis(siteAnalysis, `Restored saved estimates from ${new Date(siteAnalysis.fetchedAtIso).toLocaleString()}.`);
            }

            updateFeatureList();
            updateToolbarButtonStates();
            updateSustainabilityScore();
            if (!activeSite) handleFocusOnDrawings();
            console.log("Previous session loaded.");

        } catch (e) {
            console.error("Error loading session:", e);
            alert('Could not load the saved session. The data might be corrupted.');
            localStorage.removeItem('thePlannerGreenSession');
        }
    } else {
         // This is a fresh session
        console.log("No saved session found. Starting fresh.");
        // If it's the user's first ever visit, show the welcome modal.
        if (!localStorage.getItem('thePlannerGreenVisited')) {
            showWelcomeModal(true);
        }
    }
}

// --- Sustainability Score Logic ---
function calculateSustainabilityScore() {
    if (!drawSource) return { overall: 0, ecological: 0, efficiency: 0 };

    const features = drawSource.getFeatures();
    if (features.length === 0) return { overall: 0, ecological: 0, efficiency: 0 };

    const persona = projectPersonaSelect?.value || 'Land Owner';

    // Base weights - adjust these to tune the scoring
    const weights = {
        // Ecological weights (positive impact)
        ConservationArea: { eco: 20, eff: -5 },
        WaterCatchment: { eco: 15, eff: 5 },
        Pond: { eco: 10, eff: 2 },
        Swale: { eco: 8, eff: 3 },
        VegetationPoint: { eco: 5, eff: 1 }, // e.g., significant tree
        DrainageLine: { eco: 7, eff: 2 },
        // Efficiency weights (positive impact)
        Road: { eco: -5, eff: 15 },
        Structure: { eco: -8, eff: 10 },
        UtilityCorridor: { eco: -3, eff: 8 },
        Fence: { eco: 0, eff: 2 },
        Pipeline: { eco: -2, eff: 7 },
        UtilityPoint: { eco: -1, eff: 5 },
        // Neutral or context-dependent
        PropertyBoundary: { eco: 0, eff: 1 },
        PlanningZone: { eco: 2, eff: 4 },
        ExclusionZone: { eco: 5, eff: -10 }, // Good for ecology, bad for development
        // AI plot is neutral until classified
        AIGeneratedPlot: { eco: 1, eff: 1},
        WaterFeaturePoint: { eco: 5, eff: 1 },
        ContourLine: { eco: 1, eff: 1 },
    };

    // Persona modifiers: Adjusts weights based on the user's goal
    const personaModifiers = {
        'Permaculture Designer': { eco: 1.5, eff: 1.2 },
        'Agroforestry Expert': { eco: 1.6, eff: 1.1 },
        'Ecological Restoration': { eco: 1.8, eff: 0.8 },
        'Urban Planner': { eco: 0.9, eff: 1.5 },
        'Architect/Builder': { eco: 0.7, eff: 1.6 },
        'Investor/VC': { eco: 0.8, eff: 1.8 },
        'Land Owner': { eco: 1.0, eff: 1.0 }, // Baseline
    };

    const modifier = (personaModifiers as any)[persona] || personaModifiers['Land Owner'];

    let rawEcoScore = 0;
    let rawEffScore = 0;
    let totalArea = 0;

    features.forEach(feature => {
        const subType = feature.get('toolSubType');
        const weight = (weights as any)[subType];
        
        if (weight) {
            const geometry = feature.getGeometry();
            let sizeFactor = 1;
            
            if (geometry instanceof Polygon) {
                const area = getArea(geometry, { projection: GEODESIC_PROJECTION });
                totalArea += area;
                sizeFactor = Math.log10(area + 1); // Use log to scale impact of large areas
            } else if (geometry instanceof LineString) {
                 const length = getLength(geometry, { projection: GEODESIC_PROJECTION });
                 sizeFactor = Math.log10(length + 1) / 2; // Lines have less impact than areas
            }
            
            rawEcoScore += weight.eco * sizeFactor;
            rawEffScore += weight.eff * sizeFactor;
        }
    });
    
    const mappedEco = Math.round(Math.max(0, Math.min(100, 50 + (rawEcoScore * modifier.eco) / Math.sqrt(features.length))));
    const mappedEfficiency = Math.round(Math.max(0, Math.min(100, 50 + (rawEffScore * modifier.eff) / Math.sqrt(features.length))));
    const siteEcologicalScore = siteAnalysis?.scores.ecological;
    const siteDevelopmentScore = siteAnalysis?.scores.development;
    const ecological = siteEcologicalScore === null || siteEcologicalScore === undefined
        ? mappedEco
        : Math.round(mappedEco * 0.7 + siteEcologicalScore * 0.3);
    const efficiency = siteDevelopmentScore === null || siteDevelopmentScore === undefined
        ? mappedEfficiency
        : Math.round(mappedEfficiency * 0.7 + siteDevelopmentScore * 0.3);
    const overallScore = ecological * 0.6 + efficiency * 0.4;

    return {
        overall: Math.round(overallScore),
        ecological,
        efficiency,
    };
}


function updateSustainabilityScore() {
    const scores = calculateSustainabilityScore();
    if (sustainabilityScoreValueEl) sustainabilityScoreValueEl.textContent = scores.overall.toString();
    if (ecologicalScoreValueEl) ecologicalScoreValueEl.textContent = scores.ecological.toString();
    if (efficiencyScoreValueEl) efficiencyScoreValueEl.textContent = scores.efficiency.toString();
    if (scoreMethodExplainerEl) {
        scoreMethodExplainerEl.textContent = siteAnalysis
            ? 'Ecological = 70% mapped-feature score + 30% AQI site indicator; development = 70% mapped-feature score + 30% available wind/solar indicator. Overall = 60% ecological + 40% development. Missing source data is excluded; values are planning heuristics.'
            : 'Scores are currently based on mapped features only. Analyze the active site to add AQI, wind, and solar indicators to the ecological and development scores.';
    }
    updateGenerateBlueprintButtonState();
}

// --- UI Logic ---

function populateFeatureLibrary() {
    if (!featureLibraryContainer) return;
    featureLibraryContainer.innerHTML = ''; // Clear existing content

    featureLibrary.forEach(category => {
        const categoryDiv = document.createElement('div');
        categoryDiv.className = 'feature-category';

        const categoryTitle = document.createElement('h4');
        categoryTitle.textContent = category.name;
        categoryDiv.appendChild(categoryTitle);

        const itemsGrid = document.createElement('div');
        itemsGrid.className = 'feature-items-grid';

        category.features.forEach(feature => {
            const item = document.createElement('button');
            item.className = 'feature-item';
            item.dataset.toolId = feature.id;
            item.innerHTML = `<span>${feature.label}</span>`;
            
            item.addEventListener('click', () => {
                activateDrawTool(feature.id);
                updateFeatureLibraryUI();
            });
            itemsGrid.appendChild(item);
        });

        categoryDiv.appendChild(itemsGrid);
        featureLibraryContainer.appendChild(categoryDiv);
    });
}


function updateFeatureList() {
    if (!measurementOutputEl || !drawSource) return;

    const features = drawSource.getFeatures();
    measurementOutputEl.innerHTML = ''; // Clear list

    if (features.length === 0) {
        measurementOutputEl.innerHTML = '<li>Select a feature from the library to begin drawing.</li>';
        if (measurementNoteEl) measurementNoteEl.classList.remove('hidden');
    } else {
        if (measurementNoteEl) measurementNoteEl.classList.add('hidden');
        
        // Group features by their subtype
        const groupedFeatures: { [key: string]: Feature<Point | LineString | Polygon>[] } = {};
        features.forEach(feature => {
            const subType = feature.get('toolSubType') || 'Uncategorized';
            if (!groupedFeatures[subType]) {
                groupedFeatures[subType] = [];
            }
            groupedFeatures[subType].push(feature as Feature<Point | LineString | Polygon>);
        });

        Object.entries(groupedFeatures).forEach(([subType, featuresOfType]) => {
             const styleInfo = featureStyleCache[subType];
             if (!styleInfo) return; // Should not happen if features are drawn correctly
             
             featuresOfType.forEach(feature => {
                const li = document.createElement('li');
                const geom = feature.getGeometry();
                let detailsText = '';

                if (geom instanceof Polygon) {
                    detailsText = `Area: ${formatArea(getArea(geom, { projection: GEODESIC_PROJECTION }))}`;
                } else if (geom instanceof LineString) {
                    detailsText = `Length: ${formatLength(getLength(geom, { projection: GEODESIC_PROJECTION }))}`;
                } else if (geom instanceof Point) {
                     const coords = toLonLat(geom.getCoordinates());
                     detailsText = `Location: ${coords[1].toFixed(4)}, ${coords[0].toFixed(4)}`;
                }

                feature.set('featureDetails', detailsText); // Store details for tooltip

                const subTypeDisplay = subType.replace(/([A-Z])/g, ' $1').trim();
                const featureId = feature.get('featureId');
                const userTag = feature.get('userTag');

                let html = `
                    <div class="feature-color-swatch" style="background-color: ${styleInfo.fillColor}; border-color: ${styleInfo.strokeColor};"></div>
                    <div class="feature-details">
                        <div class="tool-subtype-display">${subTypeDisplay} #${featureId}</div>
                        ${detailsText}
                        ${userTag ? `<div class="feature-tag">Tag: ${userTag}</div>` : ''}
                    </div>
                `;
                li.innerHTML = html;
                const siteDistanceKm = getFeatureDistanceFromActiveSiteKm(feature);
                if (siteDistanceKm !== null && siteDistanceKm > 1) {
                    const warning = document.createElement('div');
                    warning.className = 'feature-site-warning';
                    warning.textContent = `⚠ Approx. ${siteDistanceKm.toFixed(1)} km from active site; check coordinate alignment.`;
                    li.querySelector('.feature-details')?.appendChild(warning);
                }
                measurementOutputEl.appendChild(li);
             });
        });
    }

    updateLegend();
}


function updateLegend() {
    if (!featureLegendContainer || !drawSource) return;

    featureLegendContainer.innerHTML = ''; // Clear existing legend

    const features = drawSource.getFeatures();
    if (features.length === 0) {
        featureLegendContainer.innerHTML = '<p class="legend-placeholder">Draw features to see them here.</p>';
        return;
    }

    const featureTypes = [...new Set(features.map(f => f.get('toolSubType')))].sort();

    featureTypes.forEach(subType => {
        if (typeof subType !== 'string') return;
        
        const styleInfo = featureStyleCache[subType];
        if (!styleInfo) return;

        const legendItem = document.createElement('div');
        legendItem.className = 'legend-item';
        legendItem.dataset.subType = subType;

        const checkbox = document.createElement('input');
        checkbox.type = 'checkbox';
        checkbox.id = `legend-toggle-${subType}`;
        checkbox.checked = visibleFeatureTypes[subType] !== false; // Default to true
        checkbox.addEventListener('change', () => {
            visibleFeatureTypes[subType] = checkbox.checked;
            drawLayer?.getSource()?.changed(); // Force redraw
        });

        const swatch = document.createElement('div');
        swatch.className = 'legend-color-swatch';
        swatch.style.backgroundColor = styleInfo.fillColor;
        swatch.style.borderColor = styleInfo.strokeColor;

        const label = document.createElement('label');
        label.className = 'legend-label';
        label.htmlFor = `legend-toggle-${subType}`;
        label.textContent = `${subType.replace(/([A-Z])/g, ' $1').trim()} (${features.filter(f => f.get('toolSubType') === subType).length})`;
        
        legendItem.appendChild(checkbox);
        legendItem.appendChild(swatch);
        legendItem.appendChild(label);
        
        legendItem.addEventListener('click', (e) => {
            if (e.target !== checkbox) {
                 if (selectedLegendItem) {
                    selectedLegendItem.classList.remove('selected');
                }
                legendItem.classList.add('selected');
                selectedLegendItem = legendItem;

                const featuresToSelect = features.filter(f => f.get('toolSubType') === subType);
                selectInteraction?.getFeatures().clear();
                featuresToSelect.forEach(f => selectInteraction?.getFeatures().push(f));
                // Manually dispatch a select event for the tagging UI
                selectInteraction?.dispatchEvent(new SelectEvent('select', featuresToSelect, [], undefined as any));
            }
        });

        featureLegendContainer.appendChild(legendItem);
    });
}


if (togglePanelBtn && panelContent) {
    togglePanelBtn.addEventListener('click', () => {
        const isExpanded = togglePanelBtn.getAttribute('aria-expanded') === 'true';
        panelContent.classList.toggle('hidden', isExpanded);
        togglePanelBtn.setAttribute('aria-expanded', String(!isExpanded));
        togglePanelBtn.textContent = isExpanded ? '＋' : '－';
    });
}

if (toggleLegendBtn && layersLegendPanel) {
    const content = layersLegendPanel.querySelector('.panel-content');
    toggleLegendBtn.addEventListener('click', () => {
        if (!content) return;
        const isExpanded = toggleLegendBtn.getAttribute('aria-expanded') === 'true';
        content.classList.toggle('hidden', isExpanded);
        toggleLegendBtn.setAttribute('aria-expanded', String(!isExpanded));
        toggleLegendBtn.textContent = isExpanded ? '＋' : '－';
    });
}

function updateGenerateBlueprintButtonState() {
    if (!generateBlueprintBtn) return;
    const isSetupComplete = !!(
        projectPersonaSelect?.value &&
        landLocationInput?.value.trim() &&
        definePurposeSelect?.value &&
        sustainabilityGoalSelect?.value &&
        landTypeSelect?.value &&
        useCaseCategorySelect?.value &&
        exampleSelect?.value
    );
    const hasDrawings = drawSource ? drawSource.getFeatures().length > 0 : false;
    const score = parseInt(sustainabilityScoreValueEl?.textContent || "0");

    generateBlueprintBtn.disabled = !(isSetupComplete && hasDrawings && score > 0);
}


// --- Blueprint Generation ---
function compileFeatureDataForAI(): string {
    if (!drawSource) return "No features have been mapped.";

    const features = drawSource.getFeatures();
    if (features.length === 0) return "No features have been mapped.";

    const featureData = features.map(feature => {
        const subType = feature.get('toolSubType') || 'Feature';
        const featureId = feature.get('featureId') || 'N/A';
        const userTag = feature.get('userTag') || 'No tag';
        const geom = feature.getGeometry();
        let details = 'N/A';
        if (geom instanceof Polygon) {
            details = `Area: ${formatArea(getArea(geom, { projection: GEODESIC_PROJECTION }))}`;
        } else if (geom instanceof LineString) {
            details = `Length: ${formatLength(getLength(geom, { projection: GEODESIC_PROJECTION }))}`;
        } else if (geom instanceof Point) {
            const coords = toLonLat(geom.getCoordinates());
            details = `Coordinates: [${coords[1].toFixed(5)}, ${coords[0].toFixed(5)}]`;
        }
        return `- Type: ${subType}, ID: #${featureId}, Tag: "${userTag}", Details: ${details}`;
    }).join('\n');

    return featureData;
}


function escapeBlueprintHtml(value: string): string {
    const entities: Record<string, string> = {
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;',
    };
    return value.replace(/[&<>"']/g, character => entities[character] || character);
}

function getSelectedLabel(select: HTMLSelectElement | null): string {
    return select?.selectedOptions[0]?.textContent?.trim() || select?.value || 'Not specified';
}

function buildLocalBlueprintHtml(mapSnapshot: string): string {
    const persona = getSelectedLabel(projectPersonaSelect);
    const location = landLocationInput?.value.trim() || 'Unspecified location';
    const purpose = getSelectedLabel(definePurposeSelect);
    const goal = getSelectedLabel(sustainabilityGoalSelect);
    const landType = getSelectedLabel(landTypeSelect);
    const useCase = getSelectedLabel(useCaseCategorySelect);
    const example = getSelectedLabel(exampleSelect);
    const scores = calculateSustainabilityScore();
    const features = drawSource?.getFeatures() || [];
    const featureCounts: Record<string, number> = Object.create(null);
    const featureRows = features.map(feature => {
        const subtype = String(feature.get('toolSubType') || 'Feature');
        const displayName = subtype.replace(/([A-Z])/g, ' $1').trim();
        featureCounts[subtype] = (featureCounts[subtype] || 0) + 1;
        const featureId = escapeBlueprintHtml(String(feature.get('featureId') || 'N/A'));
        const tag = escapeBlueprintHtml(String(feature.get('userTag') || 'No tag'));
        const geometry = feature.getGeometry();
        let details = 'Geometry details unavailable.';
        if (geometry instanceof Polygon) {
            details = `Area: ${formatArea(getArea(geometry, { projection: GEODESIC_PROJECTION }))}`;
        } else if (geometry instanceof LineString) {
            details = `Length: ${formatLength(getLength(geometry, { projection: GEODESIC_PROJECTION }))}`;
        } else if (geometry instanceof Point) {
            const [lon, lat] = toLonLat(geometry.getCoordinates());
            details = `Coordinates: ${lat.toFixed(5)}, ${lon.toFixed(5)}`;
        }
        const distanceFromSite = getFeatureDistanceFromActiveSiteKm(feature);
        const alignmentWarning = distanceFromSite !== null && distanceFromSite > 1
            ? ` <strong>Coordinate warning:</strong> about ${distanceFromSite.toFixed(1)} km from the active site.`
            : '';
        return `<li><strong>${escapeBlueprintHtml(displayName)} #${featureId}</strong> — ${escapeBlueprintHtml(details)}; tag: ${tag}.${alignmentWarning}</li>`;
    });

    const featureSummary = Object.entries(featureCounts)
        .map(([type, count]) => `${count} ${type.replace(/([A-Z])/g, ' $1').trim()}`)
        .join(', ');
    const pointRelationships: string[] = [];
    for (const pointFeature of features) {
        const pointGeometry = pointFeature.getGeometry();
        if (!(pointGeometry instanceof Point)) continue;
        const pointType = String(pointFeature.get('toolSubType') || 'Point feature').replace(/([A-Z])/g, ' $1').trim();
        for (const zoneFeature of features) {
            const zoneType = String(zoneFeature.get('toolSubType') || '');
            const zoneGeometry = zoneFeature.getGeometry();
            if (
                zoneGeometry instanceof Polygon &&
                ['PlanningZone', 'ConservationArea', 'ExclusionZone'].includes(zoneType) &&
                zoneGeometry.intersectsCoordinate(pointGeometry.getCoordinates())
            ) {
                const zoneName = zoneType.replace(/([A-Z])/g, ' $1').trim();
                pointRelationships.push(`${pointType} #${String(pointFeature.get('featureId') || 'N/A')} is inside ${zoneName} #${String(zoneFeature.get('featureId') || 'N/A')}`);
            }
        }
    }

    const hasWaterFeatures = features.some(feature =>
        ['WaterCatchment', 'Pond', 'DrainageLine', 'Swale'].includes(String(feature.get('toolSubType') || ''))
    );
    const hasEcologicalFeatures = features.some(feature =>
        ['ConservationArea', 'VegetationPoint'].includes(String(feature.get('toolSubType') || ''))
    );
    const hasInfrastructure = features.some(feature =>
        ['Road', 'Structure', 'UtilityCorridor'].includes(String(feature.get('toolSubType') || ''))
    );
    const goalAdvice: Record<string, { recommendation: string; rationale: string }> = {
        'water-security': { recommendation: 'Prioritize water security', rationale: 'Check catchment boundaries, seasonal runoff, storage capacity, and water demand before sizing water infrastructure.' },
        'biodiversity-enhancement': { recommendation: 'Strengthen habitat connectivity', rationale: 'Retain existing vegetation and connect habitat areas with locally appropriate native planting.' },
        'carbon-offset': { recommendation: 'Protect and expand long-lived vegetation', rationale: 'Estimate carbon benefits from a locally suitable planting and maintenance plan; avoid treating the estimate as a verified offset.' },
        'renewable-energy': { recommendation: 'Assess renewable energy opportunities', rationale: 'Compare solar or other locally suitable generation against site constraints, demand, shading, and grid access.' },
        'circular-economy': { recommendation: 'Plan for resource reuse', rationale: 'Identify opportunities to reduce construction waste, reuse materials, and safely reuse water and organic matter.' },
        'food-security': { recommendation: 'Support resilient local food production', rationale: 'Match crops and production areas to verified soil, water availability, and local growing conditions.' },
        'climate-resilience': { recommendation: 'Design for local climate hazards', rationale: 'Review flood, heat, drought, fire, and storm exposure using authoritative local hazard information.' },
    };
    const goalKey = sustainabilityGoalSelect?.value || '';
    const goalRecommendation = goalAdvice[goalKey] || {
        recommendation: `Advance the goal: ${goal}`,
        rationale: `Set measurable targets for ${goal.toLowerCase()} and review progress during each design stage.`,
    };
    const recommendations = [
        goalRecommendation,
        {
            recommendation: hasWaterFeatures ? 'Verify and protect mapped water features' : 'Map drainage and water management',
            rationale: hasWaterFeatures
                ? 'Confirm mapped flows and water features in the field; maintain safe setbacks and avoid blocking natural drainage.'
                : 'Identify drainage paths, runoff sources, and storage options before fixing building or planting locations.',
        },
        {
            recommendation: hasEcologicalFeatures ? 'Maintain ecological areas and buffers' : 'Add native habitat and vegetation areas',
            rationale: hasEcologicalFeatures
                ? 'Protect mapped conservation areas and significant trees, and plan connected buffers with locally native species.'
                : 'Identify existing habitat and trees, then reserve connected areas for locally native vegetation.',
        },
        {
            recommendation: hasInfrastructure ? 'Reduce infrastructure footprint' : 'Plan low-impact access and services',
            rationale: hasInfrastructure
                ? 'Review mapped access and structures for permeable surfaces, compact layouts, and reduced disturbance.'
                : 'Route future access and utilities to minimize land disturbance and avoid sensitive areas.',
        },
        {
            recommendation: siteAnalysis && isNearManjhawali(siteAnalysis.coords)
                ? 'Complete flood and water-table due diligence'
                : 'Complete local site and regulatory checks',
            rationale: siteAnalysis && isNearManjhawali(siteAnalysis.coords)
                ? 'The supplied Manjhawali/Yamuna corridor context calls for confirming SIT-206/SIT-207 applicability, flood exposure, groundwater level, soil profile, utilities, and permits with local qualified sources.'
                : 'Verify soil, slope, drainage, utilities, ownership, permits, and applicable environmental constraints with qualified local sources.',
        },
    ];

    const scoreDescription = scores.overall >= 75
        ? 'The current combined plan and available site-indicator score is relatively strong.'
        : scores.overall >= 50
            ? 'The current combined plan and available site-indicator score indicates opportunities to strengthen the design.'
            : 'The current combined plan and available site-indicator score suggests the design would benefit from additional sustainability measures.';
    const soilInfo = siteAnalysis?.soil.summary
        || 'No soil assessment is available. Verify soil conditions through an appropriate local assessment.';
    const siteDataSummary = siteAnalysis
        ? `<p><strong>Active coordinates:</strong> ${siteAnalysis.coords.lat.toFixed(5)}, ${siteAnalysis.coords.lng.toFixed(5)}. <strong>Soil (${escapeBlueprintHtml(siteAnalysis.soil.provenance)}):</strong> ${escapeBlueprintHtml(soilInfo)}</p>
        <p><strong>Sun (${escapeBlueprintHtml(siteAnalysis.sunPath.provenance)}):</strong> sunrise ${escapeBlueprintHtml(formatSiteTime(siteAnalysis.sunPath.sunrise))}, sunset ${escapeBlueprintHtml(formatSiteTime(siteAnalysis.sunPath.sunset))}; low/high-season noon altitude ${siteAnalysis.sunPath.winterNoonAltDeg}° / ${siteAnalysis.sunPath.summerNoonAltDeg}°; current GHI ${siteAnalysis.sunPath.ghiWm2 === undefined ? 'unavailable' : `${siteAnalysis.sunPath.ghiWm2} W/m²`}; daily radiation ${siteAnalysis.sunPath.dailyGhiMJm2 === undefined ? 'unavailable' : `${siteAnalysis.sunPath.dailyGhiMJm2.toFixed(1)} MJ/m²`}.</p>
        <p><strong>Wind (${escapeBlueprintHtml(siteAnalysis.wind.provenance)}):</strong> ${siteAnalysis.wind.speedMs === undefined ? 'unavailable' : `${siteAnalysis.wind.speedMs.toFixed(1)} m/s`}, direction ${siteAnalysis.wind.directionDeg === undefined ? 'unavailable' : `${Math.round(siteAnalysis.wind.directionDeg)}°`}, gust ${siteAnalysis.wind.gustMs === undefined ? 'unavailable' : `${siteAnalysis.wind.gustMs.toFixed(1)} m/s`}, calm-hour share ${siteAnalysis.wind.calmHourPercent === undefined ? 'unavailable' : `${siteAnalysis.wind.calmHourPercent}%`}.</p>
        <p><strong>Air quality (${escapeBlueprintHtml(siteAnalysis.aqi.provenance)}):</strong> US AQI ${siteAnalysis.aqi.usAqi === undefined ? 'unavailable' : Math.round(siteAnalysis.aqi.usAqi)} (${escapeBlueprintHtml(siteAnalysis.aqi.category)}), PM2.5 ${siteAnalysis.aqi.pm25 === undefined ? 'unavailable' : `${siteAnalysis.aqi.pm25.toFixed(1)} µg/m³`}, PM10 ${siteAnalysis.aqi.pm10 === undefined ? 'unavailable' : `${siteAnalysis.aqi.pm10.toFixed(1)} µg/m³`}, 24h/7d peak ${siteAnalysis.aqi.peak24h === undefined ? 'unavailable' : Math.round(siteAnalysis.aqi.peak24h)} / ${siteAnalysis.aqi.peak7d === undefined ? 'unavailable' : Math.round(siteAnalysis.aqi.peak7d)}.</p>
        <p><strong>Site scores:</strong> ecological ${siteAnalysis.scores.ecological === null ? 'unavailable' : `${siteAnalysis.scores.ecological}/100`}; development ${siteAnalysis.scores.development === null ? 'unavailable' : `${siteAnalysis.scores.development}/100`}; combined ${siteAnalysis.scores.overall === null ? 'unavailable' : `${siteAnalysis.scores.overall}/100`}. Sources: SoilGrids and Open-Meteo estimates; retrieved ${escapeBlueprintHtml(new Date(siteAnalysis.fetchedAtIso).toLocaleString())}.${siteAnalysis.sourceErrors.length ? ` Unavailable sources: ${escapeBlueprintHtml(siteAnalysis.sourceErrors.join(', '))}.` : ''}</p>`
        : '<p>No site baseline was fetched. The current score is based on mapped features only; select Analyze Site to fetch public estimates.</p>';
    const relationshipSummary = pointRelationships.length
        ? `<p>Point-in-zone checks: ${pointRelationships.map(escapeBlueprintHtml).join('; ')}.</p>`
        : '<p>No mapped point features were found inside the drawn planning, conservation, or exclusion zones. This check covers points only; verify other spatial relationships during detailed design.</p>';
    const featureList = featureRows.length
        ? `<ul>${featureRows.join('')}</ul>`
        : '<p>No mapped features are available.</p>';
    const recommendationsTable = recommendations.map(item =>
        `<tr><td>${escapeBlueprintHtml(item.recommendation)}</td><td>${escapeBlueprintHtml(item.rationale)}</td></tr>`
    ).join('');

    return `${mapSnapshot}
        <h1>Preliminary Green Blueprint for ${escapeBlueprintHtml(location)}</h1>
        <p><em>Locally generated from your project setup and map. This planning draft does not require an AI service and is not a substitute for site investigation or professional review.</em></p>
        <h2>Project Overview</h2>
        <p>Prepared for a ${escapeBlueprintHtml(persona)}. The stated purpose is ${escapeBlueprintHtml(purpose)}, with a primary sustainability goal of ${escapeBlueprintHtml(goal)}. The selected land classification is ${escapeBlueprintHtml(landType)} — ${escapeBlueprintHtml(useCase)} (${escapeBlueprintHtml(example)}).</p>
        <h2>Analysis of Mapped Features</h2>
        <p>The plan contains ${features.length} mapped feature${features.length === 1 ? '' : 's'}${featureSummary ? `: ${escapeBlueprintHtml(featureSummary)}` : ''}. These mapped items describe the current concept and should be checked against surveyed site conditions.</p>
        ${relationshipSummary}
        ${featureList}
        <h2>Sustainability &amp; Land Potential Insights</h2>
        <p>${scoreDescription} Current heuristic scores: overall ${scores.overall}/100, ecological ${scores.ecological}/100, and development ${scores.efficiency}/100. Where available, each subscore blends mapped features (70%) with its site indicator (30%); overall weights ecological at 60% and development at 40%. AQI informs ecological; wind and solar radiation inform development. Soil is presented with provenance but not scored without parcel-specific drainage data. These are planning indicators, not certified assessments.</p>
        ${siteDataSummary}
        <p>SoilGrids and Open-Meteo values are model/API estimates, not verified parcel measurements. Confirm flood, water-table, soil, air-quality, and solar conditions with appropriate local sources before design decisions.</p>
        <h2>Actionable Recommendations</h2>
        <table><thead><tr><th>Recommendation</th><th>Rationale &amp; Impact</th></tr></thead><tbody>${recommendationsTable}</tbody></table>
        <h2>Next Steps</h2>
        <p>Refine the mapped layout, check the recommendations against verified site information, and consult local planning, environmental, and engineering professionals before implementation.</p>`;
}

function handleGenerateBlueprintClick() {
    if (!blueprintModalBackdrop || !blueprintContent) return;

    let mapSnapshot = '';
    try {
        const mapCanvas = document.querySelector('#map canvas') as HTMLCanvasElement | null;
        if (mapCanvas) {
            const dataUrl = mapCanvas.toDataURL('image/png');
            mapSnapshot = `<img id="blueprint-map-snapshot" src="${dataUrl}" alt="Map snapshot of the plan">`;
        }
    } catch (error) {
        console.warn("Could not include a map snapshot in the blueprint:", error);
    }

    blueprintContent.innerHTML = buildLocalBlueprintHtml(mapSnapshot);
    blueprintModalBackdrop.classList.remove('hidden');
}

// --- Blueprint Modal Listeners ---
if (generateBlueprintBtn) {
    generateBlueprintBtn.addEventListener('click', handleGenerateBlueprintClick);
}
if (blueprintCloseBtn) {
    blueprintCloseBtn.addEventListener('click', () => blueprintModalBackdrop?.classList.add('hidden'));
}
if (blueprintDownloadPdfBtn && blueprintContent) {
    blueprintDownloadPdfBtn.addEventListener('click', () => {
        const doc = new jsPDF({ orientation: 'p', unit: 'px', format: 'a4', compress: true });
        const contentToPrint = document.getElementById('blueprint-modal-content-wrapper')!;

        html2canvas(contentToPrint, {
            scale: 2,
            useCORS: true,
            logging: true,
        }).then(canvas => {
            const pdfWidth = doc.internal.pageSize.getWidth();
            const canvasWidth = canvas.width;
            const canvasHeight = canvas.height;
            const ratio = canvasHeight / canvasWidth;
            const imgHeight = pdfWidth * ratio;
            
            let heightLeft = imgHeight;
            let position = 0;

            doc.addImage(canvas, 'PNG', 0, position, pdfWidth, imgHeight, undefined, 'FAST');
            heightLeft -= doc.internal.pageSize.getHeight();

            while (heightLeft >= 0) {
                position = heightLeft - imgHeight;
                doc.addPage();
                doc.addImage(canvas, 'PNG', 0, position, pdfWidth, imgHeight, undefined, 'FAST');
                heightLeft -= doc.internal.pageSize.getHeight();
            }
            doc.save('ThePlanner-Green-Blueprint.pdf');
        }).catch(err => {
            console.error("html2canvas failed:", err);
            alert("Sorry, could not generate the PDF. There was an issue capturing the content.");
        });
    });
}
if (blueprintEmailBtn) {
    blueprintEmailBtn.addEventListener('click', () => {
         const subject = `Green Blueprint for: ${landLocationInput?.value || 'My Project'}`;
         const body = `Hello,\n\nPlease find my preliminary green blueprint attached, created using ThePlanner.Green.\n\nThis plan outlines the proposed development for the site at ${landLocationInput?.value || '[Location]'}.\n\nKey Purpose: ${definePurposeSelect?.value || '[Purpose]'}\nSustainability Goal: ${sustainabilityGoalSelect?.value || '[Goal]'}\n\nI look forward to discussing this further.\n\nBest regards,`;
         window.location.href = `mailto:?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
    });
}


// --- Onboarding Tour Logic ---
let currentTourStep = 0;
const tourSteps = [
    {
        element: '#control-panel',
        title: 'Welcome to the Planner Tools!',
        text: 'This is your main control center. Here you can set up your project, draw features, and analyze your plan.',
        position: 'right'
    },
    {
        element: '[data-tab="setup"]',
        title: '1. Project Setup',
        text: 'Start here. Fill in your project details like location, purpose, and goals. This context helps the AI give you tailored advice.',
        position: 'bottom'
    },
    {
        element: '#land-location',
        title: 'Set Your Location',
        text: 'Enter an address or coordinates. The map will center on your active site. Select "Analyze Site" for public soil, sun, wind, and air-quality estimates.',
        position: 'bottom'
    },
    {
        element: '[data-tab="draw"]',
        title: '2. Draw Your Plan',
        text: 'Click this tab to access the feature library. This is where you bring your vision to life on the map.',
        position: 'bottom'
    },
    {
        element: '#feature-library',
        title: 'The Feature Library',
        text: 'Select any feature, like a "Property Boundary" or "Structure," and then click on the map to start drawing.',
        position: 'right'
    },
    {
        element: '#measurement-output',
        title: 'Mapped Features List',
        text: 'As you draw, your features will appear here with calculated area or length. You can also add custom tags to them.',
        position: 'right'
    },
    {
        element: '#drawing-tools-panel',
        title: 'The Map Toolbar',
        text: 'Use these icons to select, measure, undo/redo actions, save your work, or clear the map.',
        position: 'left'
    },
     {
        element: '#auto-generate-plot-btn',
        title: 'AI Auto-Generate Plot',
        text: 'Try this magic tool! Click it, then click on the map. The AI will automatically detect and draw a likely land parcel for you.',
        position: 'left'
    },
    {
        element: '[data-tab="analyze"]',
        title: '3. Analyze & Generate',
        text: 'Once you have a plan, come here to see your Sustainability Score and generate your local Green Blueprint without an AI connection.',
        position: 'bottom'
    },
    {
        element: '#generate-blueprint-btn',
        title: 'Generate Green Blueprint',
        text: 'Click here to build a project report locally from your setup and mapped features, then download it as a PDF. No AI connection is needed.',
        position: 'top'
    },
    {
        element: '#chat-toggle-btn',
        title: 'Your AI Assistant',
        text: 'Have a question? Click here to chat with your AI assistant. It understands your map and can provide expert advice!',
        position: 'top-right'
    },
];

function showWelcomeModal(show: boolean) {
    if (onboardingBackdrop) {
        onboardingBackdrop.classList.toggle('hidden', !show);
    }
}

function startTour() {
    localStorage.setItem('thePlannerGreenVisited', 'true');
    showWelcomeModal(false);
    currentTourStep = 0;
    showTourStep(currentTourStep);
}

function endTour() {
    if (tourTip) tourTip.classList.add('hidden');
    if (onboardingBackdrop) onboardingBackdrop.classList.add('hidden');
    document.querySelectorAll('.tour-highlight').forEach(el => el.classList.remove('tour-highlight'));
}


function showTourStep(stepIndex: number) {
    if (!tourTip || !onboardingBackdrop) return;
    document.querySelectorAll('.tour-highlight').forEach(el => el.classList.remove('tour-highlight'));

    if (stepIndex >= tourSteps.length) {
        endTour();
        return;
    }

    onboardingBackdrop.classList.remove('hidden');
    const step = tourSteps[stepIndex];
    const targetElement = document.querySelector(step.element) as HTMLElement;

    if (!targetElement) {
        console.warn(`Tour step element not found: ${step.element}`);
        // Skip to the next step if element doesn't exist
        showTourStep(stepIndex + 1);
        return;
    }

    targetElement.classList.add('tour-highlight');

    if (tourTipTitle) tourTipTitle.textContent = step.title;
    if (tourTipText) tourTipText.textContent = step.text;
    if (tourStepCounter) tourStepCounter.textContent = `${stepIndex + 1} / ${tourSteps.length}`;
    if (tourPrevBtn) tourPrevBtn.disabled = stepIndex === 0;
    if (tourNextBtn) tourNextBtn.textContent = stepIndex === tourSteps.length - 1 ? 'Finish' : 'Next »';


    const targetRect = targetElement.getBoundingClientRect();
    const tipRect = tourTip.getBoundingClientRect();

    let top, left;

    switch (step.position) {
        case 'right':
            top = targetRect.top;
            left = targetRect.right + 15;
            break;
        case 'left':
            top = targetRect.top;
            left = targetRect.left - tipRect.width - 15;
            break;
        case 'bottom':
            top = targetRect.bottom + 15;
            left = targetRect.left + (targetRect.width / 2) - (tipRect.width / 2);
            break;
        case 'top-right':
             top = targetRect.top - tipRect.height - 15;
             left = targetRect.right - tipRect.width;
             break;
        case 'top':
        default:
            top = targetRect.top - tipRect.height - 15;
            left = targetRect.left + (targetRect.width / 2) - (tipRect.width / 2);
            break;
    }
    
    // Boundary checks
    if (top < 10) top = 10;
    if (left < 10) left = 10;
    if (left + tipRect.width > window.innerWidth - 10) {
        left = window.innerWidth - tipRect.width - 10;
    }
    if (top + tipRect.height > window.innerHeight - 10) {
        top = window.innerHeight - tipRect.height - 10;
    }


    tourTip.style.top = `${top}px`;
    tourTip.style.left = `${left}px`;
    tourTip.classList.remove('hidden');
}


// --- Initialization and Event Listeners ---
function initializeApp() {
    if (!olMap) {
        console.error("Map not initialized. Aborting app setup.");
        return;
    }
    // Initialize UI components
    populateFeatureLibrary();
    populateLandClassificationDropdowns();

    // Attach event listeners
    if (getSoilTypeBtn) getSoilTypeBtn.addEventListener('click', handleAnalyzeSite);
    if (landLocationInput) landLocationInput.addEventListener('change', handleLocationInputChange);
    if (projectPersonaSelect) projectPersonaSelect.addEventListener('change', () => {
        updateSustainabilityScore();
        initializeChat(); // Re-initialize chat with new persona
    });
    if (definePurposeSelect) definePurposeSelect.addEventListener('change', updateGenerateBlueprintButtonState);
    if (sustainabilityGoalSelect) sustainabilityGoalSelect.addEventListener('change', updateGenerateBlueprintButtonState);


    if (selectFeaturesBtn) selectFeaturesBtn.addEventListener('click', activateSelectTool);
    if (autoGeneratePlotBtn) autoGeneratePlotBtn.addEventListener('click', activateAIGenerateTool);
    if (measureToolsBtn) measureToolsBtn.addEventListener('click', () => activateMeasureTool('LineString'));
    if (undoBtn) undoBtn.addEventListener('click', handleUndo);
    if (redoBtn) redoBtn.addEventListener('click', handleRedo);
    if (saveSessionBtn) saveSessionBtn.addEventListener('click', handleSaveSession);
    if (clearDrawingsBtn) clearDrawingsBtn.addEventListener('click', handleClearDrawings);
    if (focusOnDrawingsBtn) focusOnDrawingsBtn.addEventListener('click', handleFocusOnDrawings);
    if (exportGeoJsonBtn) exportGeoJsonBtn.addEventListener('click', () => exportFeatures('GeoJSON'));
    if (exportKmlBtn) exportKmlBtn.addEventListener('click', () => exportFeatures('KML'));


    if (streetViewBtn) streetViewBtn.addEventListener('click', () => {
        osmLayer.setVisible(true); satelliteLayer.setVisible(false); terrainLayer.setVisible(false);
    });
    if (satelliteViewBtn) satelliteViewBtn.addEventListener('click', () => {
        osmLayer.setVisible(false); satelliteLayer.setVisible(true); terrainLayer.setVisible(false);
    });
    if (terrainViewBtn) terrainViewBtn.addEventListener('click', () => {
        osmLayer.setVisible(false); satelliteLayer.setVisible(false); terrainLayer.setVisible(true);
    });

    if (currentLocationBtn) {
        currentLocationBtn.addEventListener('click', () => {
            navigator.geolocation.getCurrentPosition(position => {
                const coords = {
                    lat: position.coords.latitude,
                    lng: position.coords.longitude,
                };
                if (landLocationInput) landLocationInput.value = `${coords.lat.toFixed(5)}, ${coords.lng.toFixed(5)}`;
                setActiveCoordinates(coords, 'Device location set and map centered. Select Analyze Site to fetch public environmental estimates.');
                updateGenerateBlueprintButtonState();
            }, () => {
                alert('Could not get your location. Please ensure location services are enabled.');
            });
        });
    }

    if (saveTagBtn && featureTagInput) {
        saveTagBtn.addEventListener('click', () => {
            if (selectedFeatureForTagging) {
                const newTag = featureTagInput.value.trim();
                selectedFeatureForTagging.set('userTag', newTag);
                updateFeatureList();
                updateTaggingUI();
                 // Add to undo stack if needed
            }
        });
    }

    if (deleteFeatureBtn) {
        deleteFeatureBtn.addEventListener('click', () => {
            if (selectedFeatureForTagging && drawSource) {
                 if (confirm(`Are you sure you want to delete ${selectedFeatureForTagging.get('toolSubType')} #${selectedFeatureForTagging.get('featureId')}?`)) {
                    drawSource.removeFeature(selectedFeatureForTagging);
                    actionHistory.push({ type: 'remove-one', features: [selectedFeatureForTagging] });
                    redoStack = [];
                    selectedFeatureForTagging = null;
                    selectInteraction?.getFeatures().clear();
                    updateToolbarButtonStates();
                    updateFeatureList();
                    updateTaggingUI();
                    updateSustainabilityScore();
                 }
            }
        });
    }

    if(editGeometryBtn) {
        editGeometryBtn.addEventListener('click', () => {
            if (isEditingGeometry) {
                // We are finishing the edit
                if (currentModifyInteraction && preModifyGeometry) {
                    const feature = selectInteraction!.getFeatures().getArray()[0];
                    const newGeometry = feature.getGeometry() as (Polygon | LineString | Point);

                    actionHistory.push({
                        type: 'modify',
                        features: [feature as Feature<Polygon | LineString | Point>],
                        oldGeometries: [preModifyGeometry],
                        newGeometries: [newGeometry.clone()]
                    });
                     redoStack = [];
                     updateToolbarButtonStates();
                     updateFeatureList();
                }
                finishEditingGeometry();
            } else {
                // We are starting the edit
                if (selectedFeatureForTagging && olMap) {
                    isEditingGeometry = true;
                    selectInteraction?.setActive(false); // Disable select while modifying
                    preModifyGeometry = (selectedFeatureForTagging.getGeometry()?.clone() as (Polygon | LineString | Point)) ?? null;


                    currentModifyInteraction = new Modify({
                        features: selectInteraction!.getFeatures()
                    });
                    olMap.addInteraction(currentModifyInteraction);
                    updateTaggingUI();
                }
            }
        });
    }


    tabButtons.forEach(button => {
        button.addEventListener('click', () => {
            const tabName = button.getAttribute('data-tab');

            tabButtons.forEach(btn => btn.classList.remove('active'));
            tabContents.forEach(content => content.classList.remove('active'));

            button.classList.add('active');
            document.getElementById(`tab-${tabName}`)?.classList.add('active');
        });
    });

    if (nextToDrawBtn) {
        nextToDrawBtn.addEventListener('click', () => {
            const drawTabButton = document.querySelector('.panel-tab[data-tab="draw"]');
            drawTabButton?.dispatchEvent(new MouseEvent('click'));
        });
    }

    // Onboarding Tour Listeners
    if (startTourBtn) startTourBtn.addEventListener('click', startTour);
    if (skipTourBtn) skipTourBtn.addEventListener('click', endTour);
    if (startAppTourBtn) startAppTourBtn.addEventListener('click', startTour);
    if (tourNextBtn) tourNextBtn.addEventListener('click', () => showTourStep(++currentTourStep));
    if (tourPrevBtn) tourPrevBtn.addEventListener('click', () => showTourStep(--currentTourStep));
    if (tourEndBtn) tourEndBtn.addEventListener('click', endTour);


    // --- Final State Updates and Loading ---
    updateToolbarButtonStates();
    activateSelectTool();
    loadSession(); // Load saved data if it exists
}

// Kick off the application
initializeApp();