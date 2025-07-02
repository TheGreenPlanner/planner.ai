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
 * Fetches environmental data for a specific location, intended for the blueprint.
 * This is called on-demand to avoid rate-limiting issues.
 * @param location The string location to geocode and analyze.
 * @returns A formatted string with environmental data or an error message.
 */
async function fetchEnvironmentalDataForBlueprint(location: string): Promise<string> {
    if (!ai || !location) {
        return "Not available.";
    }

    try {
        // Step 1: Geocode the location to get lat/lon
        const geocodeResponse = await ai.models.generateContent({
            model: "gemini-2.5-flash-preview-04-17",
            contents: `Geocode the following location and return only a raw JSON object with "lat" and "lon" keys. Location: "${location}"`,
            config: { responseMimeType: "application/json" }
        });

        let geoJsonStr = geocodeResponse.text.trim();
        const fenceRegex = /^```(\w*)?\s*\n?(.*?)\n?\s*```$/s;
        let match = geoJsonStr.match(fenceRegex);
        if (match && match[2]) {
            geoJsonStr = match[2].trim();
        }
        const coordsRaw = JSON.parse(geoJsonStr);

        const coords = {
            lat: parseFloat(coordsRaw.lat),
            lon: parseFloat(coordsRaw.lon)
        };
        
        if (isNaN(coords.lat) || isNaN(coords.lon)) {
            throw new Error("Could not determine valid coordinates from the location provided.");
        }

        // Step 2: Get environmental data for the coordinates
        const envResponse = await ai.models.generateContent({
            model: "gemini-2.5-flash-preview-04-17",
            contents: `For the location at latitude ${coords.lat.toFixed(5)} and longitude ${coords.lon.toFixed(5)}, provide the current environmental data. Return a single, raw JSON object with "temperature_celsius", "aqi", and "humidity_percent" keys. Do not include markdown.`,
            config: { responseMimeType: "application/json" }
        });

        let envJsonStr = envResponse.text.trim();
        match = envJsonStr.match(fenceRegex);
        if (match && match[2]) {
            envJsonStr = match[2].trim();
        }
        const data = JSON.parse(envJsonStr);

        const temp = data.temperature_celsius !== undefined ? `${Math.round(data.temperature_celsius)}°C` : 'N/A';
        const aqi = data.aqi !== undefined ? `${data.aqi}` : 'N/A';
        const humidity = data.humidity_percent !== undefined ? `${Math.round(data.humidity_percent)}%` : 'N/A';

        return `Temperature: ${temp}, AQI: ${aqi}, Humidity: ${humidity}`;

    } catch (error) {
        console.error("Failed to fetch environmental data for blueprint:", error);
        return "Could not be determined at this time due to a server error.";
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


            updateFeatureList();
            updateToolbarButtonStates();
            updateSustainabilityScore();
            handleFocusOnDrawings(); // Zoom to the loaded project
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
    
    // Normalize scores to a 0-100 scale. This is a heuristic and can be refined.
    const normalizedEco = Math.max(0, Math.min(100, 50 + (rawEcoScore * modifier.eco) / Math.sqrt(features.length)));
    const normalizedEff = Math.max(0, Math.min(100, 50 + (rawEffScore * modifier.eff) / Math.sqrt(features.length)));
    
    // Overall score is a weighted average
    const overallScore = (normalizedEco * 0.6) + (normalizedEff * 0.4);

    return {
        overall: Math.round(overallScore),
        ecological: Math.round(normalizedEco),
        efficiency: Math.round(normalizedEff),
    };
}


function updateSustainabilityScore() {
    const scores = calculateSustainabilityScore();
    if (sustainabilityScoreValueEl) sustainabilityScoreValueEl.textContent = scores.overall.toString();
    if (ecologicalScoreValueEl) ecologicalScoreValueEl.textContent = scores.ecological.toString();
    if (efficiencyScoreValueEl) efficiencyScoreValueEl.textContent = scores.efficiency.toString();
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


async function handleGetSoilType() {
    if (!landLocationInput || !soilTypeOutput || !ai) return;

    const location = landLocationInput.value.trim();
    if (!location) {
        soilTypeOutput.textContent = 'Please enter a location first.';
        return;
    }

    const originalButtonText = getSoilTypeBtn?.textContent;
    if (getSoilTypeBtn) {
        getSoilTypeBtn.disabled = true;
        getSoilTypeBtn.innerHTML = '<div class="spinner-dark"></div>';
    }
    soilTypeOutput.classList.remove('has-data');
    soilTypeOutput.textContent = 'Analyzing location...';

    try {
        // Step 1: Geocode the location to get lat/lon
        let geocodeResponse = await ai.models.generateContent({
            model: "gemini-2.5-flash-preview-04-17",
            contents: `Geocode the following location and return only a JSON object with "lat" and "lon" keys. Location: "${location}"`,
            config: { responseMimeType: "application/json" }
        });

        let jsonStr = geocodeResponse.text.trim();
        const fenceRegex = /^```(\w*)?\s*\n?(.*?)\n?\s*```$/s;
        let match = jsonStr.match(fenceRegex);
        if (match && match[2]) {
            jsonStr = match[2].trim();
        }
        const coordsRaw = JSON.parse(jsonStr);

        const coords = {
            lat: parseFloat(coordsRaw.lat),
            lon: parseFloat(coordsRaw.lon)
        };

        if (isNaN(coords.lat) || isNaN(coords.lon)) {
            throw new Error("Could not determine valid coordinates from the location provided.");
        }

        // Center map and drop pin
        if (olMap && markerLayer) {
            const mapCoords = fromLonLat([coords.lon, coords.lat]);
            olMap.getView().animate({ center: mapCoords, zoom: 15, duration: 1500 });
            markerLayer.getSource()?.clear();
            markerLayer.getSource()?.addFeature(new Feature(new Point(mapCoords)));
        }

        // Step 2: Get soil type for the coordinates
        let soilResponse = await ai.models.generateContent({
             model: "gemini-2.5-flash-preview-04-17",
            contents: `Based on global soil databases, what are the likely soil characteristics for latitude ${coords.lat} and longitude ${coords.lon}? Provide a concise, one-paragraph summary covering type, texture, and key properties.`
        });
        
        soilTypeOutput.innerHTML = `<strong>Soil Analysis for ${coords.lat.toFixed(4)}, ${coords.lon.toFixed(4)}:</strong> ${soilResponse.text}`;
        soilTypeOutput.classList.add('has-data');

    } catch (error) {
        console.error("Error in soil type analysis:", error);
        soilTypeOutput.textContent = 'Could not analyze soil type. Please try a different location or check your connection.';
    } finally {
        if (getSoilTypeBtn) {
            getSoilTypeBtn.disabled = false;
            getSoilTypeBtn.textContent = originalButtonText;
        }
    }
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


async function handleGenerateBlueprintClick() {
    if (!ai || !blueprintModalBackdrop || !blueprintContent) return;

    blueprintContent.innerHTML = `
        <div class="blueprint-loading">
            <h2>✨ Generating Your Custom Green Blueprint...</h2>
            <p>Our AI is analyzing your plan, applying sustainability principles, and drafting your report. This may take a moment.</p>
            <div class="spinner-large"></div>
        </div>`;
    blueprintModalBackdrop.classList.remove('hidden');

    const persona = projectPersonaSelect?.value;
    const location = landLocationInput?.value;
    const purpose = definePurposeSelect?.value;
    const sustainabilityGoal = sustainabilityGoalSelect?.value;
    const landClassification = {
        type: landTypeSelect?.value,
        category: useCaseCategorySelect?.value,
        example: exampleSelect?.value,
    };
    const featureData = compileFeatureDataForAI();
    const scores = calculateSustainabilityScore();
    const soilInfo = soilTypeOutput?.classList.contains('has-data') ? soilTypeOutput.innerText : "Not analyzed.";

    const environmentalData = await fetchEnvironmentalDataForBlueprint(location!);

    const prompt = `
        You are a world-class sustainability consultant and land-use planner creating a "Preliminary Green Blueprint" document.
        The output MUST be in well-structured HTML format, using only h1, h2, p, ul, li, table, th, tr, td, strong, and em tags. Do not include a \`<html>\` or \`<body>\` tag.
        
        Here is the project data:
        - **Project Persona:** ${persona}
        - **Location:** ${location}
        - **Stated Purpose:** ${purpose}
        - **Primary Sustainability Goal:** ${sustainabilityGoal}
        - **Land Classification:** Type: ${landClassification.type}, Category: ${landClassification.category}, Example: ${landClassification.example}
        - **Current Environmental Conditions:** ${environmentalData}
        - **Soil Analysis:** ${soilInfo}
        - **Sustainability Score:** Overall: ${scores.overall}, Ecological: ${scores.ecological}, Efficiency: ${scores.efficiency}
        - **Mapped Features Data:**
        ${featureData}

        **Instructions:**
        1.  **Title:** Start with a heading titled "Preliminary Green Blueprint for ${location}".
        2.  **Project Overview:** Write a heading titled "Project Overview" followed by a paragraph summarizing the project based on the persona, purpose, and goals.
        3.  **Mapped Features Analysis:** Create a heading titled "Analysis of Mapped Features". Write a paragraph analyzing the user's plan. Comment on the layout, the types of features used, and how they relate to each other. If there are features inside other features (e.g., a 'Structure' inside a 'PlanningZone'), you MUST comment on this spatial relationship and its implications.
        4.  **Sustainability Insights:** Create a heading titled "Sustainability & Land Potential Insights". Based on the scores, soil type, and mapped features, provide actionable recommendations. Address the user's stated sustainability goal directly. Frame this from the perspective of their chosen persona.
        5.  **Recommendations Table:** Create a heading titled "Actionable Recommendations". Then, create a table with two columns: "Recommendation" and "Rationale & Impact". Provide 3-5 specific, actionable recommendations in the table.
        6.  **Concluding Remarks:** End with a heading titled "Next Steps" and a concluding paragraph that encourages the user to refine their plan and consult with local experts.
        7.  **Tone:** Maintain a professional, encouraging, and expert tone throughout.
    `;
    
    try {
        const response = await ai.models.generateContent({
             model: "gemini-2.5-flash-preview-04-17",
             contents: prompt,
        });
        
        let htmlContent = response.text;
        
        // Add map snapshot to the top
        const mapCanvas = document.querySelector('#map canvas') as HTMLCanvasElement;
        const dataUrl = mapCanvas.toDataURL('image/png');
        htmlContent = `<img id="blueprint-map-snapshot" src="${dataUrl}" alt="Map Snapshot of the Plan">` + htmlContent;

        blueprintContent.innerHTML = htmlContent;

    } catch (error) {
        console.error("Error generating blueprint:", error);
        blueprintContent.innerHTML = `
            <h2>Generation Failed</h2>
            <p>We're sorry, but the AI failed to generate the blueprint. This can sometimes happen due to high server load or a network issue.</p>
            <p><strong>Error Details:</strong> ${error instanceof Error ? error.message : String(error)}</p>
            <p>Please try again in a few moments.</p>
        `;
    }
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
         const body = `Hello,\n\nPlease find my preliminary green blueprint attached, created using ThePlanner.Green AI.\n\nThis plan outlines the proposed development for the site at ${landLocationInput?.value || '[Location]'}.\n\nKey Purpose: ${definePurposeSelect?.value || '[Purpose]'}\nSustainability Goal: ${sustainabilityGoalSelect?.value || '[Goal]'}\n\nI look forward to discussing this further.\n\nBest regards,`;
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
        text: 'Enter an address or coordinates. The map will center on your location. Try the "Soil Type" button for a quick analysis!',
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
        text: 'Once you have a plan, come here to see your Sustainability Score and generate the final AI Blueprint.',
        position: 'bottom'
    },
    {
        element: '#generate-blueprint-btn',
        title: 'Generate AI Blueprint',
        text: 'This is the main event! Click here to get a detailed, AI-generated report on your project in PDF format.',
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
    if (getSoilTypeBtn) getSoilTypeBtn.addEventListener('click', handleGetSoilType);
    if (landLocationInput) landLocationInput.addEventListener('change', updateGenerateBlueprintButtonState);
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
                const coords = fromLonLat([position.coords.longitude, position.coords.latitude]);
                olMap.getView().animate({ center: coords, zoom: 16, duration: 1000 });
                markerLayer?.getSource()?.clear();
                markerLayer?.getSource()?.addFeature(new Feature(new Point(coords)));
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