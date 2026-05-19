"use client";

import Image from "next/image";
import type { CSSProperties, UIEvent } from "react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

type Quality = "normal" | "uncommon" | "rare" | "epic" | "legendary";
type EntityKind = "reactor" | "exchanger" | "pump" | "turbine";

type EntityConfig = {
  reactor: {
    heatOutput: number;
    neighbouringBonus: number;
  };
  exchanger: {
    energyConsumption: number;
    fluidConsumption: number;
    steamOutput: number;
  };
  pump: {
    pumpingSpeed: number;
  };
  turbine: {
    fluidConsumption: number;
    powerOutput: number;
  };
};

type GridSummary = {
  reactorCount: number;
  adjacentPairs: number;
  singleReactorEquivalent: number;
};

type WikiBaseline = {
  exchangers: number;
  powerMW: number;
  pumps: number;
  reactors: number;
  turbines: number;
};

type DesignPreset = {
  columns: number;
  defaultOccupied: boolean;
  description: string;
  id: string;
  name: string;
  rows: number;
  wikiBaseline: WikiBaseline;
};

const ICONS = {
  reactor: "https://wiki.factorio.com/images/Nuclear_reactor.png",
  heatExchanger: "https://wiki.factorio.com/images/Heat_exchanger.png",
  offshorePump: "https://wiki.factorio.com/images/Offshore_pump.png",
  steamTurbine: "https://wiki.factorio.com/images/Steam_turbine.png",
  fuelCell: "https://wiki.factorio.com/images/Uranium_fuel_cell.png",
  water: "https://wiki.factorio.com/images/Water.png",
  steam: "https://wiki.factorio.com/images/Steam.png",
} as const;

const QUALITY_LABELS: Record<Quality, string> = {
  normal: "Normal",
  uncommon: "Uncommon",
  rare: "Rare",
  epic: "Epic",
  legendary: "Legendary",
};

const QUALITY_ORDER: Quality[] = [
  "normal",
  "uncommon",
  "rare",
  "epic",
  "legendary",
];

const ENTITY_LABELS: Record<EntityKind, string> = {
  reactor: "Reactor",
  exchanger: "Exchanger",
  pump: "Pump",
  turbine: "Turbine",
};

const ENTITY_QUALITIES: Record<Quality, EntityConfig> = {
  normal: {
    reactor: { heatOutput: 40, neighbouringBonus: 1 },
    exchanger: { energyConsumption: 10, fluidConsumption: 10.3, steamOutput: 103 },
    pump: { pumpingSpeed: 1200 },
    turbine: { fluidConsumption: 60, powerOutput: 5.82 },
  },
  uncommon: {
    reactor: { heatOutput: 52, neighbouringBonus: 1 },
    exchanger: { energyConsumption: 13, fluidConsumption: 13.4, steamOutput: 134 },
    pump: { pumpingSpeed: 1560 },
    turbine: { fluidConsumption: 78, powerOutput: 7.57 },
  },
  rare: {
    reactor: { heatOutput: 64, neighbouringBonus: 1 },
    exchanger: { energyConsumption: 16, fluidConsumption: 16.5, steamOutput: 165 },
    pump: { pumpingSpeed: 1920 },
    turbine: { fluidConsumption: 96, powerOutput: 9.31 },
  },
  epic: {
    reactor: { heatOutput: 76, neighbouringBonus: 1 },
    exchanger: { energyConsumption: 19, fluidConsumption: 19.6, steamOutput: 196 },
    pump: { pumpingSpeed: 2280 },
    turbine: { fluidConsumption: 114, powerOutput: 11.06 },
  },
  legendary: {
    reactor: { heatOutput: 100, neighbouringBonus: 1 },
    exchanger: { energyConsumption: 25, fluidConsumption: 25.8, steamOutput: 258 },
    pump: { pumpingSpeed: 3000 },
    turbine: { fluidConsumption: 150, powerOutput: 14.55 },
  },
};

const FUEL_CELL_ENERGY_MJ = 8000;
const CUSTOM_PRESET_ID = "custom";

function makeSinglePreset(): DesignPreset {
  return {
    columns: 1,
    defaultOccupied: true,
    description: "First useful plant from the wiki tutorial.",
    id: "single",
    name: "Single starter",
    rows: 1,
    wikiBaseline: {
      exchangers: 4,
      powerMW: 40,
      pumps: 1,
      reactors: 1,
      turbines: 7,
    },
  };
}

function makeDoubleRowPreset(columns: number, name: string): DesignPreset {
  return {
    columns,
    defaultOccupied: true,
    description: "Aligned double row; the wiki calls this the most efficient practical layout.",
    id: `double-row-${columns}`,
    name,
    rows: 2,
    wikiBaseline: {
      exchangers: 32 * columns - 16,
      powerMW: 320 * columns - 160,
      pumps: Math.ceil(0.275 * columns - 0.137),
      reactors: 2 * columns,
      turbines: 55 * columns - 27,
    },
  };
}

const DESIGN_PRESETS: DesignPreset[] = [
  makeSinglePreset(),
  makeDoubleRowPreset(1, "2 x 1 pair"),
  makeDoubleRowPreset(2, "2 x 2 compact"),
  makeDoubleRowPreset(3, "2 x 3 early scale"),
  makeDoubleRowPreset(4, "2 x 4 practical"),
  makeDoubleRowPreset(5, "2 x 5 1.44 GW"),
  makeDoubleRowPreset(6, "2 x 6 expandable"),
  makeDoubleRowPreset(8, "2 x 8 late game"),
];

const DEFAULT_PRESET = DESIGN_PRESETS.find(
  (preset) => preset.id === "double-row-4",
)!;

const numberFormatter = new Intl.NumberFormat("en-US", {
  maximumFractionDigits: 2,
});

const integerFormatter = new Intl.NumberFormat("en-US", {
  maximumFractionDigits: 0,
});

function cellKey(row: number, column: number) {
  return `${row}:${column}`;
}

function parseCellKey(key: string) {
  const [row, column] = key.split(":").map(Number);

  if (!Number.isInteger(row) || !Number.isInteger(column)) {
    return null;
  }

  return { row, column };
}

function isInBounds(row: number, column: number, rows: number, columns: number) {
  return row >= 0 && row < rows && column >= 0 && column < columns;
}

function sanitizePositiveInteger(value: string, fallback: number) {
  const parsed = Number.parseInt(value, 10);

  if (!Number.isFinite(parsed) || parsed < 1) {
    return fallback;
  }

  return parsed;
}

function formatNumber(value: number) {
  if (!Number.isFinite(value)) {
    return "Too large";
  }

  return numberFormatter.format(value);
}

function formatInteger(value: number) {
  if (!Number.isFinite(value)) {
    return "Too large";
  }

  return integerFormatter.format(value);
}

function countSparseGrid(
  rows: number,
  columns: number,
  flippedCells: Set<string>,
  neighbouringBonus: number,
): GridSummary {
  let reactorCount = 0;
  let adjacentPairs = 0;

  for (const key of flippedCells) {
    const cell = parseCellKey(key);

    if (!cell || !isInBounds(cell.row, cell.column, rows, columns)) {
      continue;
    }

    reactorCount += 1;

    if (
      cell.column + 1 < columns &&
      flippedCells.has(cellKey(cell.row, cell.column + 1))
    ) {
      adjacentPairs += 1;
    }

    if (
      cell.row + 1 < rows &&
      flippedCells.has(cellKey(cell.row + 1, cell.column))
    ) {
      adjacentPairs += 1;
    }
  }

  return {
    reactorCount,
    adjacentPairs,
    singleReactorEquivalent:
      reactorCount + 2 * neighbouringBonus * adjacentPairs,
  };
}

function countFilledGrid(
  rows: number,
  columns: number,
  flippedCells: Set<string>,
  neighbouringBonus: number,
): GridSummary {
  const totalCells = rows * columns;
  const fullAdjacentPairs =
    rows * Math.max(0, columns - 1) + columns * Math.max(0, rows - 1);
  let holes = 0;
  let holeEdges = 0;
  let adjacentHolePairs = 0;

  for (const key of flippedCells) {
    const cell = parseCellKey(key);

    if (!cell || !isInBounds(cell.row, cell.column, rows, columns)) {
      continue;
    }

    holes += 1;

    if (cell.row > 0) holeEdges += 1;
    if (cell.row + 1 < rows) holeEdges += 1;
    if (cell.column > 0) holeEdges += 1;
    if (cell.column + 1 < columns) holeEdges += 1;

    if (
      cell.column + 1 < columns &&
      flippedCells.has(cellKey(cell.row, cell.column + 1))
    ) {
      adjacentHolePairs += 1;
    }

    if (
      cell.row + 1 < rows &&
      flippedCells.has(cellKey(cell.row + 1, cell.column))
    ) {
      adjacentHolePairs += 1;
    }
  }

  const removedAdjacentPairs = holeEdges - adjacentHolePairs;
  const adjacentPairs = fullAdjacentPairs - removedAdjacentPairs;
  const reactorCount = totalCells - holes;

  return {
    reactorCount,
    adjacentPairs,
    singleReactorEquivalent:
      reactorCount + 2 * neighbouringBonus * adjacentPairs,
  };
}

function getCellOccupancy(
  defaultOccupied: boolean,
  flippedCells: Set<string>,
  row: number,
  column: number,
) {
  const flipped = flippedCells.has(cellKey(row, column));
  return defaultOccupied ? !flipped : flipped;
}

function getNeighbourCount(
  rows: number,
  columns: number,
  defaultOccupied: boolean,
  flippedCells: Set<string>,
  row: number,
  column: number,
) {
  const directions = [
    [-1, 0],
    [1, 0],
    [0, -1],
    [0, 1],
  ];

  return directions.reduce((count, [rowOffset, columnOffset]) => {
    const nextRow = row + rowOffset;
    const nextColumn = column + columnOffset;

    if (!isInBounds(nextRow, nextColumn, rows, columns)) {
      return count;
    }

    return getCellOccupancy(defaultOccupied, flippedCells, nextRow, nextColumn)
      ? count + 1
      : count;
  }, 0);
}

function IconLabel({
  alt,
  label,
  plural,
  src,
}: {
  alt: string;
  label: string;
  plural?: boolean;
  src: string;
}) {
  return (
    <span className="iconLabel">
      <span>{label}{plural ? "s" : ""}</span>
      <Image alt={alt} height={24} src={src} unoptimized width={24} />
    </span>
  );
}

function MetricCard({
  icon,
  label,
  value,
  unit,
}: {
  icon: string;
  label: string;
  value: string;
  unit?: string;
}) {
  return (
    <div className="metricCard">
      <Image alt="" height={32} src={icon} unoptimized width={32} />
      <div>
        <span>{label}</span>
        <strong>
          {value}
          {unit ? <small>{unit}</small> : null}
        </strong>
      </div>
    </div>
  );
}

function QualityPicker({
  entity,
  onChange,
  value,
}: {
  entity: EntityKind;
  onChange: (quality: Quality) => void;
  value: Quality;
}) {
  return (
    <label className="qualityField">
      <span>{ENTITY_LABELS[entity]}</span>
      <select
        aria-label={`${ENTITY_LABELS[entity]} quality`}
        onChange={(event) => onChange(event.target.value as Quality)}
        value={value}
      >
        {QUALITY_ORDER.map((quality) => (
          <option key={quality} value={quality}>
            {QUALITY_LABELS[quality]}
          </option>
        ))}
      </select>
    </label>
  );
}

export default function Home() {
  const [rows, setRows] = useState(DEFAULT_PRESET.rows);
  const [columns, setColumns] = useState(DEFAULT_PRESET.columns);
  const [cellSize, setCellSize] = useState(64);
  const [defaultOccupied, setDefaultOccupied] = useState(
    DEFAULT_PRESET.defaultOccupied,
  );
  const [flippedCells, setFlippedCells] = useState(new Set<string>());
  const [selectedPresetId, setSelectedPresetId] = useState(DEFAULT_PRESET.id);
  const [showInlineIcons, setShowInlineIcons] = useState(true);
  const [qualities, setQualities] = useState<Record<EntityKind, Quality>>({
    reactor: "normal",
    exchanger: "normal",
    pump: "normal",
    turbine: "normal",
  });
  const viewportRef = useRef<HTMLDivElement>(null);
  const [viewport, setViewport] = useState({
    height: 520,
    left: 0,
    top: 0,
    width: 820,
  });

  const entityConfig = useMemo<EntityConfig>(
    () => ({
      reactor: ENTITY_QUALITIES[qualities.reactor].reactor,
      exchanger: ENTITY_QUALITIES[qualities.exchanger].exchanger,
      pump: ENTITY_QUALITIES[qualities.pump].pump,
      turbine: ENTITY_QUALITIES[qualities.turbine].turbine,
    }),
    [qualities],
  );

  const gridSummary = useMemo(
    () =>
      defaultOccupied
        ? countFilledGrid(
            rows,
            columns,
            flippedCells,
            entityConfig.reactor.neighbouringBonus,
          )
        : countSparseGrid(
            rows,
            columns,
            flippedCells,
            entityConfig.reactor.neighbouringBonus,
          ),
    [columns, defaultOccupied, entityConfig.reactor.neighbouringBonus, flippedCells, rows],
  );

  const production = useMemo(() => {
    const heatOutput =
      gridSummary.singleReactorEquivalent * entityConfig.reactor.heatOutput;
    const heatExchangers = heatOutput / entityConfig.exchanger.energyConsumption;
    const waterPerSecond = heatExchangers * entityConfig.exchanger.fluidConsumption;
    const steamPerSecond = heatExchangers * entityConfig.exchanger.steamOutput;
    const offshorePumps = waterPerSecond / entityConfig.pump.pumpingSpeed;
    const steamTurbines = steamPerSecond / entityConfig.turbine.fluidConsumption;
    const powerOutput = steamTurbines * entityConfig.turbine.powerOutput;
    const fuelCellsPerMinute =
      (gridSummary.reactorCount *
        entityConfig.reactor.heatOutput *
        60) /
      FUEL_CELL_ENERGY_MJ;

    return {
      fuelCellsPerMinute,
      heatExchangers,
      heatOutput,
      offshorePumps,
      powerOutput,
      steamPerSecond,
      steamTurbines,
      waterPerSecond,
    };
  }, [entityConfig, gridSummary]);

  const selectedPreset = useMemo(
    () => DESIGN_PRESETS.find((preset) => preset.id === selectedPresetId),
    [selectedPresetId],
  );

  const updateViewport = useCallback(() => {
    const node = viewportRef.current;

    if (!node) {
      return;
    }

    setViewport({
      height: node.clientHeight,
      left: node.scrollLeft,
      top: node.scrollTop,
      width: node.clientWidth,
    });
  }, []);

  useEffect(() => {
    const node = viewportRef.current;

    if (!node) {
      return;
    }

    updateViewport();

    const resizeObserver = new ResizeObserver(updateViewport);
    resizeObserver.observe(node);

    return () => resizeObserver.disconnect();
  }, [updateViewport]);

  const visibleCells = useMemo(() => {
    const overscan = 4;
    const firstRow = Math.max(0, Math.floor(viewport.top / cellSize) - overscan);
    const lastRow = Math.min(
      rows - 1,
      Math.ceil((viewport.top + viewport.height) / cellSize) + overscan,
    );
    const firstColumn = Math.max(
      0,
      Math.floor(viewport.left / cellSize) - overscan,
    );
    const lastColumn = Math.min(
      columns - 1,
      Math.ceil((viewport.left + viewport.width) / cellSize) + overscan,
    );
    const cells: Array<{ column: number; row: number }> = [];

    for (let row = firstRow; row <= lastRow; row += 1) {
      for (let column = firstColumn; column <= lastColumn; column += 1) {
        cells.push({ column, row });
      }
    }

    return cells;
  }, [cellSize, columns, rows, viewport]);

  const setDimension = useCallback(
    (nextRows: number, nextColumns: number) => {
      setRows(Math.max(1, Math.floor(nextRows)));
      setColumns(Math.max(1, Math.floor(nextColumns)));
      setSelectedPresetId(CUSTOM_PRESET_ID);
      requestAnimationFrame(updateViewport);
    },
    [updateViewport],
  );

  const toggleCell = useCallback((row: number, column: number) => {
    setSelectedPresetId(CUSTOM_PRESET_ID);
    setFlippedCells((current) => {
      const next = new Set(current);
      const key = cellKey(row, column);

      if (next.has(key)) {
        next.delete(key);
      } else {
        next.add(key);
      }

      return next;
    });
  }, []);

  const applyPreset = useCallback(
    (presetId: string) => {
      const preset = DESIGN_PRESETS.find((item) => item.id === presetId);

      if (!preset) {
        setSelectedPresetId(CUSTOM_PRESET_ID);
        return;
      }

      setRows(preset.rows);
      setColumns(preset.columns);
      setDefaultOccupied(preset.defaultOccupied);
      setFlippedCells(new Set());
      setSelectedPresetId(preset.id);

      viewportRef.current?.scrollTo({ left: 0, top: 0 });
      requestAnimationFrame(updateViewport);
    },
    [updateViewport],
  );

  const handleScroll = (event: UIEvent<HTMLDivElement>) => {
    setViewport((current) => ({
      ...current,
      left: event.currentTarget.scrollLeft,
      top: event.currentTarget.scrollTop,
    }));
  };

  const canvasStyle = {
    "--cell-size": `${cellSize}px`,
    height: `${rows * cellSize}px`,
    width: `${columns * cellSize}px`,
  } as CSSProperties;

  return (
    <main className="appShell">
      <section className="workspace" aria-label="Nuclear power calculator">
        <header className="topBar">
          <div>
            <h1>Factorio Nuclear Planner</h1>
            <p>
              {selectedPreset ? `${selectedPreset.name}, ` : ""}
              {formatInteger(rows)} x {formatInteger(columns)} grid,{" "}
              {formatInteger(gridSummary.reactorCount)} reactors,{" "}
              {formatNumber(gridSummary.singleReactorEquivalent)} SRE
            </p>
          </div>
          <div className="topStats" aria-label="Primary production summary">
            <MetricCard
              icon={ICONS.reactor}
              label="Heat"
              value={formatNumber(production.heatOutput)}
              unit=" MW"
            />
            <MetricCard
              icon={ICONS.steamTurbine}
              label="Power"
              value={formatNumber(production.powerOutput)}
              unit=" MW"
            />
          </div>
        </header>

        <div className="layoutGrid">
          <aside className="controlPanel" aria-label="Grid controls">
            <div className="panelBlock">
              <h2>Presets</h2>
              <label className="presetField">
                <span>Reactor design</span>
                <select
                  aria-label="Reactor design preset"
                  onChange={(event) => applyPreset(event.target.value)}
                  value={selectedPresetId}
                >
                  <option value={CUSTOM_PRESET_ID}>Custom layout</option>
                  {DESIGN_PRESETS.map((preset) => (
                    <option key={preset.id} value={preset.id}>
                      {preset.name}
                    </option>
                  ))}
                </select>
              </label>
              {selectedPreset ? (
                <div className="presetSummary">
                  <p>{selectedPreset.description}</p>
                  <dl>
                    <div>
                      <dt>Reactors</dt>
                      <dd>{formatInteger(selectedPreset.wikiBaseline.reactors)}</dd>
                    </div>
                    <div>
                      <dt>Exchangers</dt>
                      <dd>{formatInteger(selectedPreset.wikiBaseline.exchangers)}</dd>
                    </div>
                    <div>
                      <dt>Pumps</dt>
                      <dd>{formatInteger(selectedPreset.wikiBaseline.pumps)}</dd>
                    </div>
                    <div>
                      <dt>Turbines</dt>
                      <dd>{formatInteger(selectedPreset.wikiBaseline.turbines)}</dd>
                    </div>
                    <div>
                      <dt>Power</dt>
                      <dd>{formatInteger(selectedPreset.wikiBaseline.powerMW)} MW</dd>
                    </div>
                  </dl>
                </div>
              ) : (
                <div className="presetSummary">
                  <p>Manual dimensions and cell edits.</p>
                </div>
              )}
            </div>

            <div className="panelBlock">
              <h2>Grid</h2>
              <div className="dimensionGrid">
                <label>
                  <span>Rows</span>
                  <input
                    inputMode="numeric"
                    min={1}
                    onChange={(event) =>
                      setDimension(
                        sanitizePositiveInteger(event.target.value, rows),
                        columns,
                      )
                    }
                    step={1}
                    type="number"
                    value={rows}
                  />
                </label>
                <label>
                  <span>Columns</span>
                  <input
                    inputMode="numeric"
                    min={1}
                    onChange={(event) =>
                      setDimension(
                        rows,
                        sanitizePositiveInteger(event.target.value, columns),
                      )
                    }
                    step={1}
                    type="number"
                    value={columns}
                  />
                </label>
              </div>

              <div className="buttonGrid">
                <button onClick={() => setDimension(rows + 1, columns)} type="button">
                  + Row
                </button>
                <button
                  onClick={() => setDimension(Math.max(1, rows - 1), columns)}
                  type="button"
                >
                  - Row
                </button>
                <button onClick={() => setDimension(rows, columns + 1)} type="button">
                  + Column
                </button>
                <button
                  onClick={() => setDimension(rows, Math.max(1, columns - 1))}
                  type="button"
                >
                  - Column
                </button>
              </div>
            </div>

            <div className="panelBlock">
              <h2>Reactors</h2>
              <div className="buttonGrid">
                <button
                  onClick={() => {
                    setDefaultOccupied(true);
                    setFlippedCells(new Set());
                    setSelectedPresetId(CUSTOM_PRESET_ID);
                  }}
                  type="button"
                >
                  Fill All
                </button>
                <button
                  onClick={() => {
                    setDefaultOccupied(false);
                    setFlippedCells(new Set());
                    setSelectedPresetId(CUSTOM_PRESET_ID);
                  }}
                  type="button"
                >
                  Clear All
                </button>
                <button
                  onClick={() => {
                    setDefaultOccupied((current) => !current);
                    setSelectedPresetId(CUSTOM_PRESET_ID);
                  }}
                  type="button"
                >
                  Invert
                </button>
                <button onClick={() => applyPreset(DEFAULT_PRESET.id)} type="button">
                  2 x 4
                </button>
              </div>

              <label className="rangeField">
                <span>Cell size</span>
                <input
                  max={72}
                  min={28}
                  onChange={(event) => setCellSize(Number(event.target.value))}
                  type="range"
                  value={cellSize}
                />
                <strong>{cellSize}px</strong>
              </label>
            </div>

            <div className="panelBlock">
              <h2>Quality</h2>
              <div className="qualityGrid">
                {(Object.keys(qualities) as EntityKind[]).map((entity) => (
                  <QualityPicker
                    entity={entity}
                    key={entity}
                    onChange={(quality) =>
                      setQualities((current) => ({
                        ...current,
                        [entity]: quality,
                      }))
                    }
                    value={qualities[entity]}
                  />
                ))}
              </div>
            </div>

            <label className="toggleLine">
              <input
                checked={showInlineIcons}
                onChange={(event) => setShowInlineIcons(event.target.checked)}
                type="checkbox"
              />
              <span>Inline wiki icons</span>
            </label>
          </aside>

          <section className="gridStage" aria-label="Reactor grid">
            <div className="gridToolbar">
              <span>
                {formatInteger(visibleCells.length)} visible cells of{" "}
                {formatInteger(rows * columns)}
              </span>
              <span>
                {defaultOccupied ? "Filled base" : "Empty base"} with{" "}
                {formatInteger(flippedCells.size)} edits
              </span>
            </div>
            <div
              className="gridViewport"
              onScroll={handleScroll}
              ref={viewportRef}
              role="application"
            >
              <div className="reactorCanvas" style={canvasStyle}>
                {visibleCells.map(({ row, column }) => {
                  const occupied = getCellOccupancy(
                    defaultOccupied,
                    flippedCells,
                    row,
                    column,
                  );
                  const neighbourCount = occupied
                    ? getNeighbourCount(
                        rows,
                        columns,
                        defaultOccupied,
                        flippedCells,
                        row,
                        column,
                      )
                    : 0;
                  const multiplier =
                    1 + neighbourCount * entityConfig.reactor.neighbouringBonus;

                  return (
                    <button
                      aria-label={`Row ${row + 1}, column ${column + 1}, ${
                        occupied ? "reactor" : "empty"
                      }`}
                      className={occupied ? "reactorCell active" : "reactorCell"}
                      key={`${row}:${column}`}
                      onClick={() => toggleCell(row, column)}
                      style={{
                        height: `${cellSize}px`,
                        left: `${column * cellSize}px`,
                        top: `${row * cellSize}px`,
                        width: `${cellSize}px`,
                      }}
                      type="button"
                    >
                      {occupied ? (
                        <>
                          <Image
                            alt=""
                            height={64}
                            src={ICONS.reactor}
                            unoptimized
                            width={64}
                          />
                          <span>{formatNumber(multiplier)}x</span>
                          {neighbourCount === 4 ? (
                            <b title="Four-neighbor reactor">!</b>
                          ) : null}
                        </>
                      ) : null}
                    </button>
                  );
                })}
              </div>
            </div>
          </section>

          <aside className="resultsPanel" aria-label="Production results">
            <div className="panelBlock">
              <h2>Output</h2>
              <dl className="resultList">
                <div>
                  <dt>
                    <IconLabel
                      alt="Nuclear reactor"
                      label="Reactor"
                      plural={gridSummary.reactorCount !== 1}
                      src={ICONS.reactor}
                    />
                  </dt>
                  <dd>{formatInteger(gridSummary.reactorCount)}</dd>
                </div>
                <div>
                  <dt>SRE</dt>
                  <dd>{formatNumber(gridSummary.singleReactorEquivalent)}</dd>
                </div>
                <div>
                  <dt>Adjacent pairs</dt>
                  <dd>{formatInteger(gridSummary.adjacentPairs)}</dd>
                </div>
                <div>
                  <dt>Heat output</dt>
                  <dd>{formatNumber(production.heatOutput)} MW</dd>
                </div>
              </dl>
            </div>

            <div className="panelBlock">
              <h2>Build</h2>
              <dl className="resultList buildList">
                <div>
                  <dt>
                    <IconLabel
                      alt="Heat exchanger"
                      label="Heat exchanger"
                      plural={Math.ceil(production.heatExchangers) !== 1}
                      src={ICONS.heatExchanger}
                    />
                  </dt>
                  <dd>
                    <strong>{formatInteger(Math.ceil(production.heatExchangers))}</strong>
                    <span>{formatNumber(production.heatExchangers)} exact</span>
                  </dd>
                </div>
                <div>
                  <dt>
                    <IconLabel
                      alt="Offshore pump"
                      label="Offshore pump"
                      plural={Math.ceil(production.offshorePumps) !== 1}
                      src={ICONS.offshorePump}
                    />
                  </dt>
                  <dd>
                    <strong>{formatInteger(Math.ceil(production.offshorePumps))}</strong>
                    <span>{formatNumber(production.offshorePumps)} exact</span>
                  </dd>
                </div>
                <div>
                  <dt>
                    <IconLabel
                      alt="Steam turbine"
                      label="Steam turbine"
                      plural={Math.ceil(production.steamTurbines) !== 1}
                      src={ICONS.steamTurbine}
                    />
                  </dt>
                  <dd>
                    <strong>{formatInteger(Math.ceil(production.steamTurbines))}</strong>
                    <span>{formatNumber(production.steamTurbines)} exact</span>
                  </dd>
                </div>
                <div>
                  <dt>
                    <IconLabel
                      alt="Uranium fuel cell"
                      label="Fuel cell"
                      plural={production.fuelCellsPerMinute !== 1}
                      src={ICONS.fuelCell}
                    />
                  </dt>
                  <dd>
                    <strong>{formatNumber(production.fuelCellsPerMinute)}</strong>
                    <span>per minute</span>
                  </dd>
                </div>
              </dl>
            </div>

            <div className="panelBlock">
              <h2>Flow</h2>
              <div className="flowRows">
                <p>
                  {formatNumber(production.waterPerSecond)}{" "}
                  {showInlineIcons ? (
                    <IconLabel alt="Water" label="Water" src={ICONS.water} />
                  ) : (
                    "Water"
                  )}
                  /s
                </p>
                <p>
                  {formatNumber(production.steamPerSecond)}{" "}
                  {showInlineIcons ? (
                    <IconLabel alt="Steam" label="Steam" src={ICONS.steam} />
                  ) : (
                    "Steam"
                  )}
                  /s
                </p>
                <p>{formatNumber(production.powerOutput)} MW electricity</p>
              </div>
            </div>
          </aside>
        </div>
      </section>
    </main>
  );
}
