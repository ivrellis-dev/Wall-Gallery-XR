import * as xb from 'xrblocks';
import {
  DEFAULT_PAINTING_SCALE,
  FRAME_STYLES,
  FRAME_STYLE_ORDER,
  MAX_PAINTING_SCALE,
  MIN_PAINTING_SCALE,
  PAINTINGS,
} from '../constants.ts';
import {FrameStyleId, RoomScanMetrics} from '../types.ts';

export interface GalleryUIHandlers {
  onSelectArtwork: (paintingId: string) => void;
  onSelectFrameStyle: (styleId: FrameStyleId) => void;
  onChangeScale: (scale: number) => void;
  onScanRoom: () => void;
  onToggleScanMesh: () => void;
  onRemoveSelected: () => void;
  onClearAll: () => void;
}

/**
 * Spatial Curator Palette (`UICard`) + view-space prompt (`UIOverlay`) built
 * exclusively with XR Blocks spatial UI components.
 */
export class GalleryUI extends xb.Script {
  private handlers: GalleryUIHandlers;

  private paletteCard!: xb.UICard;
  private overlay!: xb.UIOverlay;

  private scanStatusText!: xb.UIText;
  private scanButton!: xb.UIButton;
  private meshToggleButton!: xb.UIButton;
  private overlayHintText!: xb.UIText;

  private artworkButtons = new Map<string, xb.UIButton>();
  private frameButtons = new Map<FrameStyleId, xb.UIButton>();

  private scaleValueText!: xb.UIText;
  private scaleSlider!: xb.UISlider;
  private selectionInfoText!: xb.UIText;
  private removeButton!: xb.UIButton;
  private clearButton!: xb.UIButton;

  private activeArtworkId = PAINTINGS[0].id;
  private activeFrameStyle: FrameStyleId = 'oak';

  constructor(handlers: GalleryUIHandlers) {
    super();
    this.handlers = handlers;
    this.name = 'GalleryUI';
    this.buildPaletteCard();
    this.buildOverlay();
  }

  init() {
    this.paletteCard.position.set(-0.56, 1.26, -1.08);
    this.paletteCard.rotation.y = 0.28;
    this.add(this.paletteCard, this.overlay);
    this.refreshButtonStates();
  }

  getPaletteCard(): xb.UICard {
    return this.paletteCard;
  }

  getOverlay(): xb.UIOverlay {
    return this.overlay;
  }

  updateScanMetrics(metrics: RoomScanMetrics, persistentMeshVisible: boolean) {
    if (metrics.state === 'scanning') {
      const pct = Math.round(metrics.scanProgress * 100);
      this.scanStatusText.text = `Scanning room geometry… ${pct}%`;
      this.scanStatusText.style.color = '#7dd3fc';
      this.scanButton.label = 'Scanning…';
      this.scanButton.disabled = true;
    } else if (metrics.depthReady) {
      const wallPart =
        metrics.wallPlaneCount > 0
          ? `${metrics.wallPlaneCount} wall plane${metrics.wallPlaneCount === 1 ? '' : 's'} detected`
          : 'Depth mesh ready';
      this.scanStatusText.text = `${wallPart} — aim at any wall to place`;
      this.scanStatusText.style.color = '#86efac';
      this.scanButton.label = 'Rescan Room';
      this.scanButton.disabled = false;
    } else {
      this.scanStatusText.text = 'Move around to scan room walls…';
      this.scanStatusText.style.color = '#fde68a';
      this.scanButton.label = 'Scan Room';
      this.scanButton.disabled = false;
    }

    this.meshToggleButton.label = persistentMeshVisible
      ? 'Hide Mesh'
      : 'Show Mesh';
  }

  updatePlacementState(options: {
    activeArtworkId: string;
    activeFrameStyle: FrameStyleId;
    activeScale: number;
    placedCount: number;
    selectedTitle: string | null;
  }) {
    this.activeArtworkId = options.activeArtworkId;
    this.activeFrameStyle = options.activeFrameStyle;

    this.scaleSlider.value = options.activeScale;
    this.scaleValueText.text = `${Math.round(options.activeScale * 100)}%`;

    if (options.selectedTitle) {
      this.selectionInfoText.text = `Selected on wall: ${options.selectedTitle}`;
      this.removeButton.disabled = false;
    } else if (options.placedCount > 0) {
      this.selectionInfoText.text = `${options.placedCount} hung • Tap a painting to edit or drag along wall`;
      this.removeButton.disabled = true;
    } else {
      this.selectionInfoText.text =
        'Aim controller or hand ray at a wall & pinch/trigger to hang';
      this.removeButton.disabled = true;
    }

    this.clearButton.disabled = options.placedCount === 0;
    this.refreshButtonStates();
  }

  setOverlayHint(text: string) {
    this.overlayHintText.text = text;
  }

  private refreshButtonStates() {
    for (const [id, button] of this.artworkButtons.entries()) {
      const active = id === this.activeArtworkId;
      button.style.backgroundColor = active
        ? 'rgba(96, 165, 250, 0.34)'
        : 'rgba(255, 255, 255, 0.08)';
      button.style.borderColor = active ? '#60a5fa' : 'rgba(255, 255, 255, 0.14)';
      button.style.borderWidth = active ? 2 : 1;
    }

    for (const [styleId, button] of this.frameButtons.entries()) {
      const active = styleId === this.activeFrameStyle;
      button.style.backgroundColor = active
        ? 'rgba(96, 165, 250, 0.36)'
        : 'rgba(255, 255, 255, 0.08)';
      button.style.borderColor = active ? '#60a5fa' : 'rgba(255, 255, 255, 0.14)';
      button.style.borderWidth = active ? 2 : 1;
    }
  }

  private buildPaletteCard() {
    this.scanStatusText = new xb.UIText({
      text: 'Initializing room scanner…',
      style: {
        fontSize: 15,
        color: '#7dd3fc',
      },
    });

    this.scanButton = new xb.UIButton({
      label: 'Scan Room',
      icon: 'radar',
      style: {flexGrow: 1, height: 42},
      onClick: () => this.handlers.onScanRoom(),
    });

    this.meshToggleButton = new xb.UIButton({
      label: 'Show Mesh',
      icon: 'grid_on',
      style: {flexGrow: 1, height: 42},
      onClick: () => this.handlers.onToggleScanMesh(),
    });

    const headerRow = new xb.UIPanel({
      style: {
        width: '100%',
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 10,
      },
      children: [
        new xb.UIPanel({
          style: {
            flexDirection: 'row',
            alignItems: 'center',
            gap: 10,
          },
          children: [
            new xb.UIIcon({
              icon: 'wall_art',
              style: {width: 28, height: 28, color: '#93c5fd'},
            }),
            new xb.UIText({
              text: 'Wall Gallery',
              style: {fontSize: 24, fontWeight: 'bold'},
            }),
          ],
        }),
        new xb.UIText({
          text: 'Curator',
          style: {fontSize: 14, opacity: 0.65},
        }),
      ],
    });

    const scanControlsRow = new xb.UIPanel({
      style: {
        width: '100%',
        flexDirection: 'row',
        gap: 10,
      },
      children: [this.scanButton, this.meshToggleButton],
    });

    // Artwork thumbnail selector row (custom children -> ariaLabel required, no label/icon).
    const artworkRow = new xb.UIPanel({
      style: {
        width: '100%',
        flexDirection: 'row',
        gap: 8,
      },
      children: PAINTINGS.map((painting) => {
        const thumb = new xb.UIImage({
          src: painting.imageUrl,
          ariaLabel: painting.title,
          pointerEvents: 'none',
          style: {
            width: '100%',
            height: 62,
            objectFit: 'cover',
            borderRadius: 8,
          },
        });
        const caption = new xb.UIText({
          text: painting.title,
          pointerEvents: 'none',
          style: {
            fontSize: 12,
            textAlign: 'center',
            whiteSpace: 'nowrap',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
          },
        });
        const btn = new xb.UIButton({
          ariaLabel: `Select ${painting.title}`,
          style: {
            flexGrow: 1,
            flexBasis: 0,
            height: 98,
            padding: 6,
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'space-between',
            borderRadius: 12,
          },
          children: [thumb, caption],
          onClick: () => this.handlers.onSelectArtwork(painting.id),
        });
        this.artworkButtons.set(painting.id, btn);
        return btn;
      }),
    });

    // Frame style selector row.
    const frameRow = new xb.UIPanel({
      style: {
        width: '100%',
        flexDirection: 'row',
        gap: 8,
      },
      children: FRAME_STYLE_ORDER.map((styleId) => {
        const cfg = FRAME_STYLES[styleId];
        const btn = new xb.UIButton({
          label: cfg.label,
          style: {
            flexGrow: 1,
            flexBasis: 0,
            height: 38,
            fontSize: 14,
            borderRadius: 10,
          },
          onClick: () => this.handlers.onSelectFrameStyle(styleId),
        });
        this.frameButtons.set(styleId, btn);
        return btn;
      }),
    });

    this.scaleValueText = new xb.UIText({
      text: `${Math.round(DEFAULT_PAINTING_SCALE * 100)}%`,
      style: {fontSize: 16, fontWeight: 'bold'},
    });

    this.scaleSlider = new xb.UISlider({
      ariaLabel: 'Painting size',
      min: MIN_PAINTING_SCALE,
      max: MAX_PAINTING_SCALE,
      step: 0.05,
      value: DEFAULT_PAINTING_SCALE,
      style: {width: '100%', height: 38},
      onInput: (val) => {
        this.scaleValueText.text = `${Math.round(val * 100)}%`;
        this.handlers.onChangeScale(val);
      },
    });

    const scaleHeader = new xb.UIPanel({
      style: {
        width: '100%',
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
      },
      children: [
        new xb.UIText({
          text: 'Frame Size',
          style: {fontSize: 16, opacity: 0.85},
        }),
        this.scaleValueText,
      ],
    });

    this.selectionInfoText = new xb.UIText({
      text: 'Aim controller or hand ray at a wall & pinch/trigger to hang',
      style: {fontSize: 14, opacity: 0.78, lineHeight: 1.3},
    });

    this.removeButton = new xb.UIButton({
      label: 'Remove',
      icon: 'delete',
      disabled: true,
      style: {flexGrow: 1, height: 40},
      onClick: () => this.handlers.onRemoveSelected(),
    });

    this.clearButton = new xb.UIButton({
      label: 'Clear Wall',
      icon: 'layers_clear',
      disabled: true,
      style: {flexGrow: 1, height: 40},
      onClick: () => this.handlers.onClearAll(),
    });

    const actionsRow = new xb.UIPanel({
      style: {
        width: '100%',
        flexDirection: 'row',
        gap: 10,
      },
      children: [this.removeButton, this.clearButton],
    });

    this.paletteCard = new xb.UICard({
      size: {width: 0.72, height: 'auto'},
      manipulation: true,
      edge: true,
      style: {
        flexDirection: 'column',
        gap: 12,
        padding: 18,
        borderRadius: 22,
      },
      children: [
        headerRow,
        this.scanStatusText,
        scanControlsRow,
        new xb.UIText({
          text: 'Artwork',
          style: {fontSize: 15, fontWeight: 'bold', opacity: 0.85},
        }),
        artworkRow,
        new xb.UIText({
          text: 'Frame Finish',
          style: {fontSize: 15, fontWeight: 'bold', opacity: 0.85},
        }),
        frameRow,
        scaleHeader,
        this.scaleSlider,
        this.selectionInfoText,
        actionsRow,
      ],
    });
    this.paletteCard.name = 'Curator Palette';
  }

  private buildOverlay() {
    this.overlayHintText = new xb.UIText({
      text: 'Point at a wall with controller or hand and pinch/click to hang a painting.',
      pointerEvents: 'none',
      style: {
        fontSize: 17,
        textAlign: 'center',
        lineHeight: 1.3,
      },
    });

    this.overlay = new xb.UIOverlay({
      style: {
        width: 680,
        position: 'absolute',
        left: '50%',
        bottom: 24,
        transform: {translateX: '-50%'},
        flexDirection: 'column',
        gap: 6,
      },
      children: [new xb.UIExitButton(), this.overlayHintText],
    });
    this.overlay.name = 'Wall Gallery HUD';
  }
}
