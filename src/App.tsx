import React, { useState, useEffect } from "react";
import * as XLSX from "xlsx";
import html2canvas from "html2canvas";
import { jsPDF } from "jspdf";
import "./styles.css";
// import KMapRenderer from "./KMapRenderer";
import CircuitRenderer from "./CircuitRenderer";

// =====================================================================
// 動態變數名稱
// =====================================================================
export const getStateVarName = (index, totalVars, conv) => {
  if (conv === "ABC") return String.fromCharCode(65 + (totalVars - 1 - index));
  if (conv === "CBA") return String.fromCharCode(65 + index);
  return `Q${index}`;
};

export const getFfInputName = (ffType, pin, svName) => {
  const suffix =
    svName.startsWith("Q") && !isNaN(svName.charAt(1))
      ? svName.substring(1)
      : svName;
  return `${pin}${suffix}`;
};

const chunkArray = (arr, size) => {
  return arr.reduce(
    (acc, _, i) => (i % size ? acc : [...acc, arr.slice(i, i + size)]),
    []
  );
};

// =====================================================================
// 演算法核心: Quine-McCluskey
// =====================================================================
const simplifyEquation = (ones, dcs, numVars, varNames) => {
  let qmSteps = {
    passes: [],
    primeImplicants: [],
    chart: {},
    essentialPIs: [],
    selectedPIs: [],
  };

  if (ones.length === 0) return { equation: "0", groups: [], qmSteps: null };
  const totalTerms = Math.pow(2, numVars);
  if (ones.length + dcs.length === totalTerms)
    return {
      equation: "1",
      groups: [{ bits: "-".repeat(numVars), eq: "1" }],
      qmSteps: null,
    };

  let groups = {};
  [...ones, ...dcs].forEach((m) => {
    let bin = m.toString(2).padStart(numVars, "0");
    let count = (bin.match(/1/g) || []).length;
    if (!groups[count]) groups[count] = [];
    groups[count].push({ bits: bin, minterms: [m], used: false });
  });

  const cloneGroups = (g) => {
    let res = {};
    for (let k in g) {
      res[k] = g[k].map((item) => ({
        bits: item.bits,
        minterms: [...item.minterms],
        used: item.used,
      }));
    }
    return res;
  };

  let passRecords = [];
  let primeImplicants = [];
  let merging = true;

  while (merging) {
    merging = false;
    let nextGroups = {};
    let groupKeys = Object.keys(groups)
      .map(Number)
      .sort((a, b) => a - b);

    for (let i = 0; i < groupKeys.length - 1; i++) {
      let g1 = groups[groupKeys[i]];
      let g2 = groups[groupKeys[i + 1]];
      if (!g1 || !g2) continue;

      for (let t1 of g1) {
        for (let t2 of g2) {
          let diffCount = 0;
          let diffIdx = -1;
          for (let k = 0; k < numVars; k++) {
            if (t1.bits[k] !== t2.bits[k]) {
              diffCount++;
              diffIdx = k;
            }
          }
          if (diffCount === 1) {
            merging = true;
            t1.used = true;
            t2.used = true;
            let newBits =
              t1.bits.substring(0, diffIdx) +
              "-" +
              t1.bits.substring(diffIdx + 1);
            let newMinterms = [
              ...new Set([...t1.minterms, ...t2.minterms]),
            ].sort((a, b) => a - b);
            let newCount = (newBits.match(/1/g) || []).length;

            if (!nextGroups[newCount]) nextGroups[newCount] = [];
            if (!nextGroups[newCount].some((x) => x.bits === newBits)) {
              nextGroups[newCount].push({
                bits: newBits,
                minterms: newMinterms,
                used: false,
              });
            }
          }
        }
      }
    }

    passRecords.push(cloneGroups(groups));

    for (let k in groups) {
      for (let t of groups[k]) {
        if (!t.used && !primeImplicants.some((p) => p.bits === t.bits)) {
          primeImplicants.push({ bits: t.bits, minterms: [...t.minterms] });
        }
      }
    }
    groups = nextGroups;
  }

  if (Object.keys(groups).length > 0) passRecords.push(cloneGroups(groups));
  qmSteps.passes = passRecords;
  qmSteps.primeImplicants = primeImplicants.map((p) => ({
    bits: p.bits,
    minterms: [...p.minterms],
  }));

  let chart = {};
  ones.forEach((m) => (chart[m] = []));
  primeImplicants.forEach((pi, idx) => {
    pi.minterms.forEach((m) => {
      if (chart[m] !== undefined) chart[m].push(idx);
    });
  });
  qmSteps.chart = chart;

  let essentialPIs = [];
  let covered = new Set();
  for (let m in chart) {
    if (chart[m].length === 1) {
      let piIdx = chart[m][0];
      if (!essentialPIs.includes(piIdx)) {
        essentialPIs.push(piIdx);
        primeImplicants[piIdx].minterms.forEach((min) => covered.add(min));
      }
    }
  }
  qmSteps.essentialPIs = [...essentialPIs];

  let remainingMinterms = ones.filter((m) => !covered.has(m));
  let selectedPIs = [...essentialPIs];

  if (remainingMinterms.length > 0) {
    let remainingPIs = primeImplicants
      .map((pi, idx) => ({ pi, idx }))
      .filter((p) => !essentialPIs.includes(p.idx));
    let minCover = null;
    const findCover = (mintermsToCover, currentCover, piPool) => {
      if (mintermsToCover.length === 0) {
        if (!minCover || currentCover.length < minCover.length)
          minCover = [...currentCover];
        return;
      }
      if (piPool.length === 0) return;
      let nextPi = piPool[0];
      let nextPool = piPool.slice(1);
      findCover(mintermsToCover, currentCover, nextPool);
      let newlyCovered = mintermsToCover.filter((m) =>
        nextPi.pi.minterms.includes(m)
      );
      if (newlyCovered.length > 0) {
        let stillToCover = mintermsToCover.filter(
          (m) => !newlyCovered.includes(m)
        );
        findCover(stillToCover, [...currentCover, nextPi.idx], nextPool);
      }
    };
    findCover(remainingMinterms, [], remainingPIs);
    if (minCover) selectedPIs.push(...minCover);
  }
  qmSteps.selectedPIs = [...selectedPIs];

  let groupsData = selectedPIs.map((idx) => {
    let bits = primeImplicants[idx].bits;
    let termVars = [];
    for (let i = 0; i < numVars; i++) {
      if (bits[i] !== "-") {
        let isComplement = bits[i] === "0";
        termVars.push(varNames[i] + (isComplement ? "'" : ""));
      }
    }
    let eq = termVars.length > 0 ? termVars.join("·") : "1";
    return { bits, eq };
  });

  return {
    equation: groupsData.map((g) => g.eq).join(" + "),
    groups: groupsData,
    qmSteps,
  };
};

// =====================================================================
// [UI 畫布區] K-map
// =====================================================================
const KMapRenderer = ({
  targetName,
  numVars,
  ones,
  dcs,
  resultObj,
  isDarkMode,
  varNames,
}) => {
  if (numVars > 4)
    return (
      <div style={{ color: "#999", padding: "20px" }}>
        If there are more than 4 variables, K-map visualization is not currently
        supported.
      </div>
    );

  const theme = {
    textMain: isDarkMode ? "#e0e0e0" : "#333",
    textSec: isDarkMode ? "#aaa" : "#666",
    gridLine: isDarkMode ? "#555" : "#999",
    cellZero: isDarkMode ? "#666" : "#aaa",
    cellOne: isDarkMode ? "#fff" : "#000",
  };

  const cellW = 60,
    cellH = 60,
    headerW = 65;
  let colVars = "",
    rowVars = "",
    colCodes = [],
    rowCodes = [];
  const safeVars = varNames || ["X", "Q1", "Q0", "Q2"];

  if (numVars === 2) {
    colVars = safeVars[0];
    rowVars = safeVars[1];
    colCodes = ["0", "1"];
    rowCodes = ["0", "1"];
  } else if (numVars === 3) {
    colVars = safeVars[0];
    rowVars = `${safeVars[1]} ${safeVars[2]}`;
    colCodes = ["0", "1"];
    rowCodes = ["00", "01", "11", "10"];
  } else if (numVars === 4) {
    colVars = `${safeVars[0]} ${safeVars[1]}`;
    rowVars = `${safeVars[2]} ${safeVars[3]}`;
    colCodes = ["00", "01", "11", "10"];
    rowCodes = ["00", "01", "11", "10"];
  }

  const getCellValue = (colCode, rowCode) => {
    const minterm = parseInt(colCode + rowCode, 2);
    if (ones.includes(minterm)) return "1";
    if (dcs.includes(minterm)) return "X";
    return "0";
  };

  const getSegments = (indices, maxLen) => {
    if (indices.length === 0) return [];
    let sorted = [...indices].sort((a, b) => a - b);
    if (maxLen === 4) {
      if (sorted.length === 4) return [{ start: 0, span: 4 }];
      if (sorted.length === 2) {
        if (sorted[0] === 0 && sorted[1] === 3)
          return [
            { start: 0, span: 1 },
            { start: 3, span: 1 },
          ];
        if (sorted[0] === 0 && sorted[1] === 1) return [{ start: 0, span: 2 }];
        if (sorted[0] === 1 && sorted[1] === 2) return [{ start: 1, span: 2 }];
        if (sorted[0] === 2 && sorted[1] === 3) return [{ start: 2, span: 2 }];
      }
      if (sorted.length === 1) return [{ start: sorted[0], span: 1 }];
    }
    if (maxLen === 2) {
      if (sorted.length === 2) return [{ start: 0, span: 2 }];
      if (sorted.length === 1) return [{ start: sorted[0], span: 1 }];
    }
    return [];
  };

  const colors = ["#f5222d", "#1890ff", "#52c41a", "#fa8c16", "#722ed1"];

  const renderBoxes = () => {
    if (!resultObj || !resultObj.groups) return null;
    return resultObj.groups.map((g, gIdx) => {
      let color = colors[gIdx % colors.length];
      let colLen = numVars === 4 ? 2 : 1;
      let colMask = g.bits.substring(0, colLen);
      let rowMask = g.bits.substring(colLen);

      let matchMask = (code, mask) => {
        for (let i = 0; i < mask.length; i++)
          if (mask[i] !== "-" && mask[i] !== code[i]) return false;
        return true;
      };

      let colIndices = colCodes
        .map((c, i) => (matchMask(c, colMask) ? i : -1))
        .filter((i) => i !== -1);
      let rowIndices = rowCodes
        .map((c, i) => (matchMask(c, rowMask) ? i : -1))
        .filter((i) => i !== -1);
      let colSegs = getSegments(colIndices, colCodes.length);
      let rowSegs = getSegments(rowIndices, rowCodes.length);

      let rects = [];
      colSegs.forEach((c) => {
        rowSegs.forEach((r) => {
          rects.push({ x: c.start, y: r.start, w: c.span, h: r.span });
        });
      });
      let inset = 4 + gIdx * 3;

      return (
        <g key={gIdx}>
          {rects.map((rect, rIdx) => (
            <rect
              key={rIdx}
              x={rect.x * cellW + inset}
              y={rect.y * cellH + inset}
              width={rect.w * cellW - inset * 2}
              height={rect.h * cellH - inset * 2}
              fill={color}
              fillOpacity="0.12"
              stroke={color}
              strokeWidth="3"
              rx="8"
              style={{ pointerEvents: "none", transition: "all 0.3s" }}
            />
          ))}
        </g>
      );
    });
  };

  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        width: "100%",
        padding: "10px",
      }}
    >
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          width: "100%",
          marginBottom: "15px",
        }}
      >
        <h4 style={{ margin: "0", color: theme.textMain, fontSize: "16px" }}>
          K-Map ({targetName})
        </h4>
        <div style={{ display: "flex", gap: "10px" }}>
          {resultObj &&
            resultObj.groups &&
            resultObj.groups.map((g, i) => (
              <span
                key={i}
                style={{
                  color: colors[i % colors.length],
                  fontSize: "13px",
                  fontWeight: "bold",
                }}
              >
                ■ {g.eq}
              </span>
            ))}
        </div>
      </div>

      <div style={{ display: "flex", flexDirection: "column" }}>
        <div style={{ display: "flex" }}>
          <div
            style={{
              width: headerW,
              paddingRight: "10px",
              textAlign: "right",
              alignSelf: "flex-end",
              fontWeight: "bold",
              color: theme.textSec,
            }}
          >
            {rowVars}
          </div>
          <div>
            <div
              style={{
                textAlign: "center",
                fontWeight: "bold",
                color: theme.textSec,
                marginBottom: "5px",
              }}
            >
              {colVars}
            </div>
            <div style={{ display: "flex" }}>
              {colCodes.map((code) => (
                <div
                  key={code}
                  style={{
                    width: cellW,
                    textAlign: "center",
                    fontWeight: "bold",
                    color: theme.textSec,
                  }}
                >
                  {code}
                </div>
              ))}
            </div>
          </div>
        </div>

        <div style={{ display: "flex", marginTop: "5px" }}>
          <div
            style={{ width: headerW, display: "flex", flexDirection: "column" }}
          >
            {rowCodes.map((rowCode) => (
              <div
                key={rowCode}
                style={{
                  height: cellH,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "flex-end",
                  paddingRight: "10px",
                  fontWeight: "bold",
                  color: theme.textSec,
                }}
              >
                {rowCode}
              </div>
            ))}
          </div>

          <div
            style={{
              position: "relative",
              width: colCodes.length * cellW,
              height: rowCodes.length * cellH,
              borderTop: `1px solid ${theme.gridLine}`,
              borderLeft: `1px solid ${theme.gridLine}`,
            }}
          >
            {rowCodes.map((rowCode, rIdx) =>
              colCodes.map((colCode, cIdx) => {
                const val = getCellValue(colCode, rowCode);
                return (
                  <div
                    key={colCode + rowCode}
                    style={{
                      position: "absolute",
                      left: cIdx * cellW,
                      top: rIdx * cellH,
                      width: cellW,
                      height: cellH,
                      borderBottom: `1px solid ${theme.gridLine}`,
                      borderRight: `1px solid ${theme.gridLine}`,
                      boxSizing: "border-box",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      fontSize: "20px",
                      color: val === "1" ? theme.cellOne : theme.cellZero,
                      fontWeight: val === "1" ? "bold" : "normal",
                    }}
                  >
                    {val}
                  </div>
                );
              })
            )}
            <svg
              width={colCodes.length * cellW}
              height={rowCodes.length * cellH}
              style={{
                position: "absolute",
                left: 0,
                top: 0,
                pointerEvents: "none",
              }}
            >
              {renderBoxes()}
            </svg>
          </div>
        </div>
      </div>
      <div
        style={{
          marginTop: "25px",
          fontSize: "16px",
          fontWeight: "bold",
          color: "#1890ff",
          fontFamily: "monospace",
        }}
      >
        (Simplified) {targetName} = {resultObj ? resultObj.equation : "0"}
      </div>
    </div>
  );
};

// =====================================================================
// [UI 畫布區] OUTPUT 2: Q-M 演算法步驟
// =====================================================================
const QmStepViewer = ({ targetName, qmSteps, ones, isDarkMode, equation }) => {
  if (!qmSteps)
    return (
      <div
        style={{
          padding: "20px",
          color: isDarkMode ? "#aaa" : "#666",
          textAlign: "center",
        }}
      >
        The result is a CONSTANT, so no further simplification is required.
      </div>
    );

  const theme = {
    textMain: isDarkMode ? "#e0e0e0" : "#333",
    textSec: isDarkMode ? "#aaa" : "#666",
    border: isDarkMode ? "#444" : "#ccc",
    bgPanel: isDarkMode ? "#1e1e1e" : "#fff",
    tableHeader: isDarkMode ? "#2c2c2c" : "#fafafa",
    highlight: isDarkMode ? "#177ddc" : "#1890ff",
    essential: isDarkMode ? "#d48806" : "#fa8c16",
    checked: "#52c41a",
  };

  const tableStyle = {
    borderCollapse: "collapse",
    width: "100%",
    fontSize: "13px",
    marginBottom: "15px",
    background: theme.bgPanel,
  };
  const thStyle = {
    border: `1px solid ${theme.border}`,
    padding: "8px",
    background: theme.tableHeader,
    color: theme.textSec,
  };
  const tdStyle = {
    border: `1px solid ${theme.border}`,
    padding: "8px",
    textAlign: "center",
    color: theme.textMain,
  };

  return (
    <div>
      <div style={{ marginBottom: "25px" }}>
        <h4
          style={{
            color: theme.highlight,
            marginBottom: "12px",
            borderBottom: `1px dashed ${theme.border}`,
            paddingBottom: "5px",
          }}
        >
          Step 1: Minterms Grouping & Merging
        </h4>
        <div
          style={{
            display: "flex",
            gap: "15px",
            flexWrap: "wrap",
            alignItems: "flex-start",
          }}
        >
          {qmSteps.passes.map((pass, pIdx) => {
            const groupKeys = Object.keys(pass)
              .map(Number)
              .sort((a, b) => a - b);
            if (groupKeys.length === 0) return null;
            return (
              <div key={pIdx} style={{ flex: "1 1 220px", minWidth: "220px" }}>
                <div
                  style={{
                    fontWeight: "bold",
                    marginBottom: "8px",
                    color: theme.textSec,
                    background: theme.tableHeader,
                    padding: "4px 8px",
                    borderRadius: "4px",
                    border: `1px solid ${theme.border}`,
                    display: "inline-block",
                  }}
                >
                  Pass {pIdx}
                </div>
                <table style={tableStyle}>
                  <thead>
                    <tr>
                      <th style={thStyle}>Group</th>
                      <th style={thStyle}>Minterms</th>
                      <th style={thStyle}>Binary</th>
                    </tr>
                  </thead>
                  <tbody>
                    {groupKeys.map((k) =>
                      pass[k].map((item, iIdx) => (
                        <tr key={`${k}-${iIdx}`}>
                          {iIdx === 0 ? (
                            <td
                              rowSpan={pass[k].length}
                              style={{
                                ...tdStyle,
                                fontWeight: "bold",
                                background: theme.tableHeader,
                              }}
                            >
                              {k}
                            </td>
                          ) : null}
                          <td style={tdStyle}>{item.minterms.join(", ")}</td>
                          <td
                            style={{
                              ...tdStyle,
                              fontFamily: "monospace",
                              textAlign: "left",
                              paddingLeft: "20px",
                            }}
                          >
                            {item.bits}{" "}
                            {item.used ? (
                              <span
                                style={{
                                  color: theme.checked,
                                  marginLeft: "5px",
                                  fontWeight: "bold",
                                }}
                              >
                                ✓
                              </span>
                            ) : (
                              ""
                            )}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            );
          })}
        </div>
      </div>

      <div style={{ marginBottom: "25px" }}>
        <h4
          style={{
            color: theme.highlight,
            marginBottom: "12px",
            borderBottom: `1px dashed ${theme.border}`,
            paddingBottom: "5px",
          }}
        >
          Step 2: Prime Implicant Chart
        </h4>
        {ones.length > 0 ? (
          <div style={{ overflowX: "auto" }}>
            <table style={tableStyle}>
              <thead>
                <tr>
                  <th style={thStyle}>Prime Implicants</th>
                  {ones.map((m) => (
                    <th key={m} style={thStyle}>
                      {m}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {qmSteps.primeImplicants.map((pi, pIdx) => {
                  const isSelected = qmSteps.selectedPIs.includes(pIdx);
                  const isEssential = qmSteps.essentialPIs.includes(pIdx);
                  return (
                    <tr
                      key={pIdx}
                      style={{
                        background: isSelected
                          ? isDarkMode
                            ? "#112233"
                            : "#e6f7ff"
                          : "transparent",
                      }}
                    >
                      <td
                        style={{
                          ...tdStyle,
                          textAlign: "left",
                          fontWeight: isSelected ? "bold" : "normal",
                        }}
                      >
                        {isEssential ? (
                          <span style={{ color: theme.essential }}>
                            ★ Essential{" "}
                          </span>
                        ) : isSelected ? (
                          "✔️ Selected "
                        ) : (
                          ""
                        )}
                        <br />
                        <span
                          style={{
                            fontFamily: "monospace",
                            color: theme.highlight,
                          }}
                        >
                          {pi.bits}
                        </span>{" "}
                        ({pi.minterms.join(", ")})
                      </td>
                      {ones.map((m) => (
                        <td
                          key={m}
                          style={{
                            ...tdStyle,
                            fontWeight: qmSteps.chart[m]?.includes(pIdx)
                              ? "bold"
                              : "normal",
                            color: qmSteps.chart[m]?.includes(pIdx)
                              ? isDarkMode
                                ? "#fff"
                                : "#000"
                              : theme.textSec,
                          }}
                        >
                          {qmSteps.chart[m]?.includes(pIdx) ? "X" : ""}
                        </td>
                      ))}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <div
            style={{
              color: theme.textSec,
              padding: "10px",
              background: theme.tableHeader,
              borderRadius: "4px",
            }}
          >
            Equation is 0. No ONES to cover.
          </div>
        )}
      </div>

      <div style={{ marginBottom: "10px" }}>
        <h4
          style={{
            color: theme.highlight,
            marginBottom: "12px",
            borderBottom: `1px dashed ${theme.border}`,
            paddingBottom: "5px",
          }}
        >
          Step 3: Final Simplified Equation
        </h4>
        <div
          style={{
            padding: "15px 20px",
            background: isDarkMode ? "#112233" : "#e6f7ff",
            borderRadius: "6px",
            border: `1px solid ${isDarkMode ? "#177ddc" : "#91d5ff"}`,
            display: "inline-block",
          }}
        >
          <span
            style={{
              fontSize: "15px",
              color: theme.textSec,
              marginRight: "12px",
              fontWeight: "bold",
            }}
          >
            Result:
          </span>
          <span
            style={{
              fontSize: "22px",
              fontWeight: "bold",
              fontFamily: "monospace",
              color: theme.textMain,
            }}
          >
            {targetName} ={" "}
            <span style={{ color: theme.highlight }}>{equation || "0"}</span>
          </span>
        </div>
      </div>
    </div>
  );
};

// =====================================================================
// [主程式區] React介面與資料管理
// =====================================================================
export default function App() {
  const [modelType, setModelType] = useState("Mealy");
  const [ffType, setFfType] = useState("JK");
  const [numStates, setNumStates] = useState(3);
  const [stateTable, setStateTable] = useState([]);
  const [errorMsg, setErrorMsg] = useState("");

  const [inputName, setInputName] = useState("X");
  const [outputName, setOutputName] = useState("Z");
  const [stateVarConv, setStateVarConv] = useState("Q");

  const [equationsData, setEquationsData] = useState({});
  const [mintermsData, setMintermsData] = useState({});
  const [targetsData, setTargetsData] = useState({});
  const [selectedTarget, setSelectedTarget] = useState(null);

  const [generatedConfig, setGeneratedConfig] = useState({
    inputName: "X",
    outputName: "Z",
    stateVarConv: "Q",
    varNames: ["X", "Q1", "Q0"],
  });

  const [showWelcome, setShowWelcome] = useState(true);
  const [showSettings, setShowSettings] = useState(false);
  const [showExcelModal, setShowExcelModal] = useState(false);
  const [showAbout, setShowAbout] = useState(false);
  const [isExporting, setIsExporting] = useState(false);

  const [appSettings, setAppSettings] = useState({
    isDarkMode: false,
    showGrid: true,
    wireThickness: 2,
    clockEdge: "Rising",
  });

  const isDarkMode = appSettings.isDarkMode;

  const theme = {
    bgMain: isDarkMode ? "#121212" : "#ffffff",
    bgPanel: isDarkMode ? "#1e1e1e" : "#fdfdfd",
    bgHeader: isDarkMode ? "#2c2c2c" : "#f0f0f0",
    textMain: isDarkMode ? "#e0e0e0" : "#333",
    textSecondary: isDarkMode ? "#aaa" : "#666",
    border: isDarkMode ? "#444" : "#ccc",
    borderLight: isDarkMode ? "#333" : "#e8e8e8",
    inputBg: isDarkMode ? "#2a2a2a" : "#e9ecef",
    accentBg: isDarkMode ? "#0d2a46" : "#e6f7ff",
    accentBorder: isDarkMode ? "#177ddc" : "#1890ff",
    dangerBg: isDarkMode ? "#4a1c1c" : "#ffebee",
    dangerText: isDarkMode ? "#ff4d4f" : "#d32f2f",
    output1Bg: isDarkMode ? "#112233" : "#f0f8ff",
    output1Border: isDarkMode ? "#177ddc" : "#1890ff",
    output2Bg: isDarkMode ? "#2b1d11" : "#fff7e6",
    output2Border: isDarkMode ? "#d46b08" : "#fa8c16",
    output2Text: isDarkMode ? "#fa8c16" : "#fa8c16",
    output3Bg: isDarkMode ? "#162312" : "#f6ffed",
    output3Border: isDarkMode ? "#49aa19" : "#52c41a",
    footerBg: isDarkMode ? "#1e1e1e" : "#ffffff",
  };

  const validStateLetters = Array.from({ length: numStates }, (_, i) =>
    String.fromCharCode(65 + i)
  );

  const clearOutputs = () => {
    setEquationsData({});
    setMintermsData({});
    setTargetsData({});
    setSelectedTarget(null);
  };

  const generateTable = (statesCount) => {
    const letters = Array.from({ length: statesCount }, (_, i) =>
      String.fromCharCode(65 + i)
    );
    const newTable = [];
    let idCounter = 1;
    letters.forEach((state) => {
      newTable.push({
        id: idCounter++,
        presentState: state,
        inputX: "0",
        nextState: "",
        outputZ: "",
      });
      newTable.push({
        id: idCounter++,
        presentState: state,
        inputX: "1",
        nextState: "",
        outputZ: "",
      });
    });
    setStateTable(newTable);
    setErrorMsg("");
    clearOutputs();
  };

  useEffect(() => {
    generateTable(numStates);
  }, []);

  const handleCellChange = (id, field, value) => {
    let newValue = value.toUpperCase();
    let currentError = "";
    if (
      field === "nextState" &&
      newValue !== "" &&
      !validStateLetters.includes(newValue)
    ) {
      currentError = `⚠️ Error: Next State can only accept ${validStateLetters.join(
        ", "
      )} !`;
      newValue = "";
    }
    if (
      field === "outputZ" &&
      newValue !== "" &&
      !["0", "1", "X"].includes(newValue)
    ) {
      currentError = "⚠️ Error: Output can only accept 0, 1 or X !";
      newValue = "";
    }
    setErrorMsg(currentError);
    const updatedTable = stateTable.map((row) =>
      row.id === id ? { ...row, [field]: newValue } : row
    );
    setStateTable(updatedTable);
    clearOutputs();
  };

  const loadExample = () => {
    const EXAMPLE_STATE_TABLE = [
      { id: 1, presentState: "A", inputX: "0", nextState: "A", outputZ: "0" },
      { id: 2, presentState: "A", inputX: "1", nextState: "B", outputZ: "0" },
      { id: 3, presentState: "B", inputX: "0", nextState: "C", outputZ: "1" },
      { id: 4, presentState: "B", inputX: "1", nextState: "A", outputZ: "0" },
      { id: 5, presentState: "C", inputX: "0", nextState: "A", outputZ: "1" },
      { id: 6, presentState: "C", inputX: "1", nextState: "C", outputZ: "1" },
    ];
    setNumStates(3);
    setStateTable(EXAMPLE_STATE_TABLE);
    setErrorMsg("");
    clearOutputs();
  };

  const clearTable = () => generateTable(numStates);

  const downloadExcelTemplate = () => {
    const headerRow = ["Present", inputName || "X", "Next", outputName || "Z"];
    const ws = XLSX.utils.aoa_to_sheet([
      headerRow,
      ["A", "0", "A", "0"],
      ["A", "1", "B", "1"],
    ]);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Template");
    XLSX.writeFile(wb, "StateTable_Template.xlsx");
    setShowExcelModal(false);
  };

  const handleExcelImport = (event) => {
    const file = event.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (e) => {
      try {
        const data = new Uint8Array(e.target.result);
        const workbook = XLSX.read(data, { type: "array" });
        const worksheet = workbook.Sheets[workbook.SheetNames[0]];
        const jsonData = XLSX.utils.sheet_to_json(worksheet, { header: 1 });
        const parseCell = (cell) =>
          cell !== undefined && cell !== null ? String(cell) : "";

        if (jsonData.length > 0) {
          const headerRow = jsonData[0];
          if (headerRow.length >= 4) {
            const importedInputName = parseCell(headerRow[1])
              .replace(/[^A-Za-z0-9_]/g, "")
              .trim()
              .substring(0, 2);
            const importedOutputName = parseCell(headerRow[3])
              .replace(/[^A-Za-z0-9_]/g, "")
              .trim()
              .substring(0, 2);
            if (importedInputName) setInputName(importedInputName);
            if (importedOutputName) setOutputName(importedOutputName);
          }
        }

        let rawExcelData = [];
        let uniqueStates = new Set();
        for (let i = 1; i < jsonData.length; i++) {
          const row = jsonData[i];
          if (row.length === 0) continue;
          const present = parseCell(row[0]).toUpperCase();
          const inputX = parseCell(row[1]);
          const next = parseCell(row[2]).toUpperCase();
          const outputZ = parseCell(row[3]).toUpperCase();
          if (present) uniqueStates.add(present);
          rawExcelData.push({ present, inputX, next, outputZ });
        }

        const statesCount = Math.max(2, uniqueStates.size || 2);
        if (statesCount > 8) {
          setErrorMsg(
            "⚠️ Import failed: Number of states exceeded the limit (maximum of 8 states supported)!"
          );
          return;
        }

        const validLetters = Array.from({ length: statesCount }, (_, i) =>
          String.fromCharCode(65 + i)
        );

        const mappedTable = [];
        let idCounter = 1;
        let hasImportError = false;
        validLetters.forEach((state) => {
          ["0", "1"].forEach((xVal) => {
            const matchRow = rawExcelData.find(
              (r) => r.present === state && r.inputX === xVal
            );
            let finalNext = "",
              finalZ = "";
            if (matchRow) {
              if (matchRow.next !== "" && validLetters.includes(matchRow.next))
                finalNext = matchRow.next;
              else if (matchRow.next !== "") hasImportError = true;
              if (
                matchRow.outputZ !== "" &&
                ["0", "1", "X"].includes(matchRow.outputZ)
              )
                finalZ = matchRow.outputZ;
              else if (matchRow.outputZ !== "") hasImportError = true;
            }
            mappedTable.push({
              id: idCounter++,
              presentState: state,
              inputX: xVal,
              nextState: finalNext,
              outputZ: finalZ,
            });
          });
        });

        setNumStates(statesCount);
        setStateTable(mappedTable);
        setErrorMsg(
          hasImportError
            ? "⚠️ The imported Excel file contained invalid values, which have been automatically filtered out!"
            : ""
        );
        clearOutputs();
      } catch (error) {
        setErrorMsg("⚠️ Excel parsing failed. Please check the file format.");
      }
    };
    reader.readAsArrayBuffer(file);
    event.target.value = "";
  };

  const handleGenerate = () => {
    const requiredBits = Math.ceil(Math.log2(numStates));
    const totalVars = requiredBits + 1;

    const inName = inputName.trim() || "X";
    const outName = outputName.trim() || "Z";
    const varNames = [inName];
    for (let i = requiredBits - 1; i >= 0; i--) {
      varNames.push(getStateVarName(i, requiredBits, stateVarConv));
    }

    setGeneratedConfig({
      inputName: inName,
      outputName: outName,
      stateVarConv,
      varNames,
    });

    const encodeState = (letter) => {
      if (!letter) return null;
      const dec = letter.charCodeAt(0) - 65;
      return dec.toString(2).padStart(requiredBits, "0");
    };

    const getExcitation = (type, q, qNext) => {
      if (q === null || qNext === null)
        return type === "JK" || type === "SR" ? { 1: "X", 2: "X" } : "X";
      if (type === "D") return qNext;
      if (type === "T") return q === qNext ? "0" : "1";
      if (type === "SR") {
        if (q === "0" && qNext === "0") return { 1: "0", 2: "X" };
        if (q === "0" && qNext === "1") return { 1: "1", 2: "0" };
        if (q === "1" && qNext === "0") return { 1: "0", 2: "1" };
        if (q === "1" && qNext === "1") return { 1: "X", 2: "0" };
      }
      if (type === "JK") {
        if (q === "0" && qNext === "0") return { 1: "0", 2: "X" };
        if (q === "0" && qNext === "1") return { 1: "1", 2: "X" };
        if (q === "1" && qNext === "0") return { 1: "X", 2: "1" };
        if (q === "1" && qNext === "1") return { 1: "X", 2: "0" };
      }
    };

    const targets = {};
    const initTarget = (name) => {
      targets[name] = { ones: [], dcs: [] };
    };

    for (let i = 0; i < requiredBits; i++) {
      const svName = getStateVarName(i, requiredBits, stateVarConv);
      if (ffType === "JK") {
        initTarget(getFfInputName("JK", "J", svName));
        initTarget(getFfInputName("JK", "K", svName));
      } else if (ffType === "SR") {
        initTarget(getFfInputName("SR", "S", svName));
        initTarget(getFfInputName("SR", "R", svName));
      } else {
        initTarget(getFfInputName(ffType, ffType, svName));
      }
    }
    initTarget(outName);

    stateTable.forEach((row) => {
      const qBin = encodeState(row.presentState);
      const qNextBin = encodeState(row.nextState);
      const xVal = row.inputX;
      if (!qBin) return;

      const mintermIndex = parseInt(xVal + qBin, 2);

      if (modelType === "Mealy") {
        if (row.outputZ === "1") targets[outName].ones.push(mintermIndex);
        else if (row.outputZ === "X" || row.outputZ === "")
          targets[outName].dcs.push(mintermIndex);
      } else {
        const mintermIndexX0 = parseInt("0" + qBin, 2);
        const mintermIndexX1 = parseInt("1" + qBin, 2);
        if (row.outputZ === "1") {
          if (!targets[outName].ones.includes(mintermIndexX0))
            targets[outName].ones.push(mintermIndexX0, mintermIndexX1);
        } else if (row.outputZ === "X" || row.outputZ === "") {
          if (!targets[outName].dcs.includes(mintermIndexX0))
            targets[outName].dcs.push(mintermIndexX0, mintermIndexX1);
        }
      }

      for (let i = 0; i < requiredBits; i++) {
        const bitQ = qBin[requiredBits - 1 - i];
        const bitQNext = qNextBin ? qNextBin[requiredBits - 1 - i] : null;
        const excitation = getExcitation(ffType, bitQ, bitQNext);
        const svName = getStateVarName(i, requiredBits, stateVarConv);

        if (ffType === "JK" || ffType === "SR") {
          const name1 =
            ffType === "JK"
              ? getFfInputName("JK", "J", svName)
              : getFfInputName("SR", "S", svName);
          const name2 =
            ffType === "JK"
              ? getFfInputName("JK", "K", svName)
              : getFfInputName("SR", "R", svName);
          if (excitation[1] === "1") targets[name1].ones.push(mintermIndex);
          else if (excitation[1] === "X") targets[name1].dcs.push(mintermIndex);
          if (excitation[2] === "1") targets[name2].ones.push(mintermIndex);
          else if (excitation[2] === "X") targets[name2].dcs.push(mintermIndex);
        } else {
          const name = getFfInputName(ffType, ffType, svName);
          if (excitation === "1") targets[name].ones.push(mintermIndex);
          else if (excitation === "X") targets[name].dcs.push(mintermIndex);
        }
      }
    });

    const maxMinterm = Math.pow(2, requiredBits + 1) - 1;
    const stateMask = (1 << requiredBits) - 1;
    for (let i = 0; i <= maxMinterm; i++) {
      const stateIndex = i & stateMask;
      if (stateIndex >= numStates) {
        Object.keys(targets).forEach((key) => {
          if (!targets[key].ones.includes(i) && !targets[key].dcs.includes(i))
            targets[key].dcs.push(i);
        });
      }
    }

    const formattedEquations = {};
    const formattedMinterms = {};
    Object.keys(targets).forEach((key) => {
      const onesStr = targets[key].ones.sort((a, b) => a - b).join(",");
      const dcsStr = targets[key].dcs.sort((a, b) => a - b).join(",");
      if (targets[key].ones.length === 0) formattedMinterms[key] = "0";
      else
        formattedMinterms[key] = `Σm(${onesStr})${
          dcsStr ? ` + d(${dcsStr})` : ""
        }`;
      formattedEquations[key] = simplifyEquation(
        targets[key].ones,
        targets[key].dcs,
        totalVars,
        varNames
      );
    });

    setMintermsData(formattedMinterms);
    setEquationsData(formattedEquations);
    setTargetsData(targets);
    setSelectedTarget(Object.keys(targets)[0]);
  };

  const handleExportReport = () => {
    if (Object.keys(equationsData).length === 0) {
      alert(
        "Please click 'GENERATE' to generate the circuit data before exporting the report!"
      );
      return;
    }
    setIsExporting(true);
  };

  useEffect(() => {
    if (isExporting) {
      const generatePDF = async () => {
        try {
          const pdf = new jsPDF({
            orientation: "landscape",
            unit: "mm",
            format: "a4",
            compress: true,
          });
          const pages = document.querySelectorAll(".pdf-page");

          for (let i = 0; i < pages.length; i++) {
            const canvas = await html2canvas(pages[i], {
              scale: 1.5,
              useCORS: true,
              backgroundColor: "#ffffff",
            });
            const imgData = canvas.toDataURL("image/jpeg", 0.7);
            if (i > 0) pdf.addPage();

            const imgProps = pdf.getImageProperties(imgData);
            const pdfWidth = pdf.internal.pageSize.getWidth();
            const pdfHeight = pdf.internal.pageSize.getHeight();
            const ratio = imgProps.width / imgProps.height;
            const pdfRatio = pdfWidth / pdfHeight;

            let finalW = pdfWidth;
            let finalH = pdfHeight;
            if (ratio > pdfRatio) {
              finalH = pdfWidth / ratio;
            } else {
              finalW = pdfHeight * ratio;
            }
            const x = (pdfWidth - finalW) / 2;
            const y = (pdfHeight - finalH) / 2;

            pdf.addImage(imgData, "JPEG", x, y, finalW, finalH);
          }
          pdf.save("Sequential_Circuit_Report.pdf");
        } catch (error) {
          console.error("PDF Generation Error:", error);
          alert(
            "An error occurred while exporting the PDF. Please try again later!"
          );
        } finally {
          setIsExporting(false);
        }
      };
      setTimeout(generatePDF, 800);
    }
  }, [isExporting]);

  const requiredBits = Math.ceil(Math.log2(numStates));

  const generateEquationRows = () => {
    if (Object.keys(equationsData).length === 0) return [];
    const rows = [];
    for (let i = requiredBits - 1; i >= 0; i--) {
      const svName = getStateVarName(
        i,
        requiredBits,
        generatedConfig.stateVarConv
      );
      if (ffType === "JK" || ffType === "SR") {
        const p1 = ffType === "JK" ? "J" : "S";
        const p2 = ffType === "JK" ? "K" : "R";
        const net1 = getFfInputName(ffType, p1, svName);
        const net2 = getFfInputName(ffType, p2, svName);
        rows.push({
          bit: svName,
          isFirst: true,
          inputName: net1,
          resultObj: equationsData[net1],
          min: mintermsData[net1],
        });
        rows.push({
          bit: svName,
          isFirst: false,
          inputName: net2,
          resultObj: equationsData[net2],
          min: mintermsData[net2],
        });
      } else {
        const netD = getFfInputName(ffType, ffType, svName);
        rows.push({
          bit: svName,
          isFirst: true,
          inputName: netD,
          resultObj: equationsData[netD],
          min: mintermsData[netD],
        });
      }
    }
    rows.push({
      bit: "Out",
      isFirst: true,
      inputName: generatedConfig.outputName,
      resultObj: equationsData[generatedConfig.outputName],
      min: mintermsData[generatedConfig.outputName],
    });
    return rows;
  };
  const equationRows = generateEquationRows();
  const kmapVars = equationRows
    .map((r) => r.inputName)
    .filter((name) => name !== generatedConfig.outputName);

  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        height: "100vh",
        overflow: "hidden",
        fontFamily: "sans-serif",
        background: theme.bgMain,
      }}
    >
      <main
        style={{
          flex: 1,
          overflow: "hidden",
          display: "flex",
          gap: "30px",
          padding: "20px 20px 0 20px",
          alignItems: "stretch",
        }}
      >
        {/* ==================== 左欄：INPUT ZONE ==================== */}
        <div
          style={{
            width: "380px",
            flexShrink: 0,
            height: "100%",
            overflowY: "auto",
            paddingBottom: "20px",
            boxSizing: "border-box",
          }}
        >
          {/* 系統的標題 */}
          <div
            style={{
              marginBottom: "20px",
              textAlign: "center",
              borderBottom: `2px solid ${theme.borderLight}`,
              paddingBottom: "15px",
            }}
          >
            <h2
              style={{
                margin: "0",
                color: "#1890ff",
                fontSize: "22px",
                letterSpacing: "1px",
                lineHeight: "1.4",
              }}
            >
              Sequential Circuit Design
              <br />
              Automation System
            </h2>
          </div>

          <div
            style={{
              border: `1px solid ${theme.border}`,
              padding: "15px",
              marginBottom: "15px",
              borderRadius: "5px",
              background: theme.bgPanel,
              color: theme.textMain,
            }}
          >
            <h4 style={{ margin: "0 0 10px 0" }}>1. SYSTEM SETTINGS</h4>
            <div style={{ display: "flex", gap: "10px" }}>
              <label
                style={{ flex: 1, display: "flex", flexDirection: "column" }}
              >
                <span
                  style={{
                    fontWeight: "bold",
                    fontSize: "12px",
                    color: theme.textSecondary,
                    marginBottom: "4px",
                  }}
                >
                  Model Type
                </span>
                <select
                  value={modelType}
                  onChange={(e) => {
                    setModelType(e.target.value);
                    clearOutputs();
                  }}
                  style={{
                    padding: "6px",
                    borderRadius: "4px",
                    background: theme.inputBg,
                    color: theme.textMain,
                    border: `1px solid ${theme.border}`,
                  }}
                >
                  <option value="Mealy">Mealy Model</option>
                  <option value="Moore">Moore Model</option>
                </select>
              </label>
              <label
                style={{ flex: 1, display: "flex", flexDirection: "column" }}
              >
                <span
                  style={{
                    fontWeight: "bold",
                    fontSize: "12px",
                    color: theme.textSecondary,
                    marginBottom: "4px",
                  }}
                >
                  Flip-Flop Type
                </span>
                <select
                  value={ffType}
                  onChange={(e) => {
                    setFfType(e.target.value);
                    clearOutputs();
                  }}
                  style={{
                    padding: "6px",
                    borderRadius: "4px",
                    background: theme.inputBg,
                    color: theme.textMain,
                    border: `1px solid ${theme.border}`,
                  }}
                >
                  <option value="D">D</option>
                  <option value="SR">SR</option>
                  <option value="T">T</option>
                  <option value="JK">JK</option>
                </select>
              </label>
              <label
                style={{ flex: 1, display: "flex", flexDirection: "column" }}
              >
                <span
                  style={{
                    fontWeight: "bold",
                    fontSize: "12px",
                    color: theme.textSecondary,
                    marginBottom: "4px",
                  }}
                >
                  States
                </span>
                <select
                  value={numStates}
                  onChange={(e) => {
                    const newVal = Number(e.target.value);
                    setNumStates(newVal);
                    generateTable(newVal);
                  }}
                  style={{
                    padding: "6px",
                    borderRadius: "4px",
                    background: theme.inputBg,
                    color: theme.textMain,
                    border: `1px solid ${theme.border}`,
                  }}
                >
                  {Array.from({ length: 7 }, (_, i) => i + 2).map((num) => (
                    <option key={num} value={num}>
                      {num}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          </div>

          <div
            style={{
              border: `1px solid ${theme.border}`,
              padding: "15px",
              borderRadius: "5px",
              background: theme.bgPanel,
              color: theme.textMain,
            }}
          >
            <h4 style={{ margin: "0 0 10px 0" }}>2. STATE TABLE INPUT</h4>

            <div
              style={{
                display: "flex",
                flexWrap: "wrap",
                gap: "10px",
                marginBottom: "15px",
                background: theme.inputBg,
                padding: "12px",
                borderRadius: "5px",
                border: `1px solid ${theme.borderLight}`,
              }}
            >
              <label
                style={{
                  display: "flex",
                  flexDirection: "column",
                  flex: 1,
                  minWidth: "120px",
                }}
              >
                <span
                  style={{
                    fontWeight: "bold",
                    fontSize: "12px",
                    color: theme.textSecondary,
                    marginBottom: "4px",
                  }}
                >
                  Input Variable
                </span>
                <input
                  type="text"
                  value={inputName}
                  onChange={(e) => {
                    setInputName(e.target.value.replace(/[^A-Za-z0-9_]/g, ""));
                    clearOutputs();
                  }}
                  onBlur={(e) => {
                    if (!e.target.value.trim()) setInputName("X");
                  }}
                  maxLength={2}
                  style={{
                    padding: "6px",
                    borderRadius: "4px",
                    border: `1px solid ${theme.border}`,
                    background: theme.bgPanel,
                    color: theme.textMain,
                  }}
                />
              </label>
              <label
                style={{
                  display: "flex",
                  flexDirection: "column",
                  flex: 1,
                  minWidth: "120px",
                }}
              >
                <span
                  style={{
                    fontWeight: "bold",
                    fontSize: "12px",
                    color: theme.textSecondary,
                    marginBottom: "4px",
                  }}
                >
                  Output Variable
                </span>
                <input
                  type="text"
                  value={outputName}
                  onChange={(e) => {
                    setOutputName(e.target.value.replace(/[^A-Za-z0-9_]/g, ""));
                    clearOutputs();
                  }}
                  onBlur={(e) => {
                    if (!e.target.value.trim()) setOutputName("Z");
                  }}
                  maxLength={2}
                  style={{
                    padding: "6px",
                    borderRadius: "4px",
                    border: `1px solid ${theme.border}`,
                    background: theme.bgPanel,
                    color: theme.textMain,
                  }}
                />
              </label>
              <label
                style={{
                  display: "flex",
                  flexDirection: "column",
                  flex: 2,
                  minWidth: "200px",
                }}
              >
                <span
                  style={{
                    fontWeight: "bold",
                    fontSize: "12px",
                    color: theme.textSecondary,
                    marginBottom: "4px",
                  }}
                >
                  State Variable Naming
                </span>
                <select
                  value={stateVarConv}
                  onChange={(e) => {
                    setStateVarConv(e.target.value);
                    clearOutputs();
                  }}
                  style={{
                    padding: "6px",
                    borderRadius: "4px",
                    border: `1px solid ${theme.border}`,
                    background: theme.bgPanel,
                    color: theme.textMain,
                  }}
                >
                  <option value="Q">Q0, Q1, Q2...</option>
                  <option value="ABC">A, B, C...</option>
                  <option value="CBA">..., C, B, A</option>
                </select>
              </label>
            </div>

            <div
              style={{
                marginBottom: "10px",
                display: "flex",
                gap: "10px",
                flexWrap: "wrap",
              }}
            >
              <button
                onClick={loadExample}
                style={{
                  padding: "6px 12px",
                  cursor: "pointer",
                  background: theme.accentBg,
                  color: theme.textMain,
                  border: `1px solid ${theme.accentBorder}`,
                  borderRadius: "4px",
                }}
              >
                Load Example
              </button>
              <button
                onClick={clearTable}
                style={{
                  padding: "6px 12px",
                  cursor: "pointer",
                  background: theme.dangerBg,
                  color: theme.textMain,
                  border: `1px solid ${theme.dangerBorder}`,
                  borderRadius: "4px",
                }}
              >
                Clear Table
              </button>
              <button
                onClick={() => setShowExcelModal(true)}
                style={{
                  padding: "6px 12px",
                  cursor: "pointer",
                  background: theme.inputBg,
                  color: theme.textMain,
                  border: `1px solid ${theme.border}`,
                  borderRadius: "4px",
                }}
              >
                📂 Load Excel
              </button>
            </div>

            <div
              style={{
                height: "24px",
                color: theme.dangerText,
                fontWeight: "bold",
                marginBottom: "5px",
                fontSize: "14px",
              }}
            >
              {errorMsg}
            </div>

            {/* State Table 標題 */}
            <h4
              style={{
                margin: "10px 0 5px 0",
                color: theme.textMain,
                textAlign: "left",
                fontSize: "15px",
              }}
            >
              State Table
            </h4>
            <table
              border="1"
              cellPadding="6"
              style={{
                borderCollapse: "collapse",
                textAlign: "center",
                background: theme.bgPanel,
                width: "100%",
                borderColor: theme.border,
              }}
            >
              <thead style={{ background: theme.bgHeader }}>
                <tr>
                  <th>Present</th>
                  <th>{inputName || "X"}</th>
                  <th>Next</th>
                  <th>{outputName || "Z"}</th>
                </tr>
              </thead>
              <tbody>
                {stateTable.map((row) => (
                  <tr key={row.id}>
                    <td>
                      <input
                        type="text"
                        value={row.presentState}
                        readOnly
                        style={{
                          width: "100%",
                          boxSizing: "border-box",
                          textAlign: "center",
                          background: theme.inputBg,
                          color: theme.textMain,
                          border: `1px solid ${theme.border}`,
                        }}
                      />
                    </td>
                    <td>
                      <input
                        type="text"
                        value={row.inputX}
                        readOnly
                        style={{
                          width: "100%",
                          boxSizing: "border-box",
                          textAlign: "center",
                          background: theme.inputBg,
                          color: theme.textMain,
                          border: `1px solid ${theme.border}`,
                        }}
                      />
                    </td>
                    <td>
                      <input
                        type="text"
                        value={row.nextState}
                        onChange={(e) =>
                          handleCellChange(row.id, "nextState", e.target.value)
                        }
                        maxLength={1}
                        style={{
                          width: "100%",
                          boxSizing: "border-box",
                          textAlign: "center",
                          background: "transparent",
                          color: theme.textMain,
                          border: `1px solid ${theme.border}`,
                        }}
                      />
                    </td>
                    <td>
                      <input
                        type="text"
                        value={row.outputZ}
                        onChange={(e) =>
                          handleCellChange(row.id, "outputZ", e.target.value)
                        }
                        maxLength={1}
                        style={{
                          width: "100%",
                          boxSizing: "border-box",
                          textAlign: "center",
                          background: "transparent",
                          color: theme.textMain,
                          border: `1px solid ${theme.border}`,
                        }}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* ==================== 右欄：OUTPUT 1, 2, 3 ==================== */}
        <div
          style={{
            flexGrow: 1,
            display: "flex",
            flexDirection: "column",
            gap: "30px",
            minWidth: 0,
            height: "100%",
            overflowY: "auto",
            overflowX: "hidden",
            paddingRight: "5px",
            paddingBottom: "20px",
            boxSizing: "border-box",
          }}
        >
          <div
            style={{
              display: "flex",
              gap: "30px",
              alignItems: "stretch",
              width: "100%",
            }}
          >
            <div
              style={{
                flex: 1,
                minWidth: 0,
                border: `1px solid ${theme.output1Border}`,
                padding: "20px",
                borderRadius: "5px",
                background: theme.output1Bg,
                display: "flex",
                flexDirection: "column",
              }}
            >
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "baseline",
                }}
              >
                <h3
                  style={{
                    margin: "0 0 15px 0",
                    color: "#1890ff",
                    fontSize: "16px",
                  }}
                >
                  OUTPUT 1: EQUATIONS
                </h3>
                <span style={{ fontSize: "12px", color: theme.textSecondary }}>
                  👉 Click a row to switch K-Map
                </span>
              </div>
              <p
                style={{
                  fontWeight: "bold",
                  marginBottom: "10px",
                  color: theme.textMain,
                }}
              >
                Flip-Flop Input and Output Equations
              </p>
              <p style={{ marginBottom: "15px", color: theme.textSecondary }}>
                ALL Variables:{" "}
                <strong style={{ color: theme.textMain }}>
                  {generatedConfig.varNames.join(" ")}
                </strong>
              </p>

              {Object.keys(equationsData).length === 0 ? (
                <div
                  style={{
                    padding: "40px 20px",
                    textAlign: "center",
                    color: theme.textSecondary,
                    background: theme.bgPanel,
                    border: `1px solid ${theme.borderLight}`,
                    borderRadius: "4px",
                  }}
                >
                  Please click "GENERATE" below to generate the equation.
                </div>
              ) : (
                <div style={{ overflowX: "auto" }}>
                  <table
                    style={{
                      width: "100%",
                      borderCollapse: "collapse",
                      textAlign: "center",
                      border: `1px solid ${theme.borderLight}`,
                      background: theme.bgPanel,
                      cursor: "pointer",
                      color: theme.textMain,
                    }}
                  >
                    <thead style={{ background: theme.bgHeader }}>
                      <tr>
                        <th
                          style={{
                            padding: "10px",
                            borderBottom: `1px solid ${theme.borderLight}`,
                            borderRight: `1px solid ${theme.borderLight}`,
                          }}
                        >
                          Flip-Flop
                        </th>
                        <th
                          style={{
                            padding: "10px",
                            borderBottom: `1px solid ${theme.borderLight}`,
                            borderRight: `1px solid ${theme.borderLight}`,
                          }}
                        >
                          Input
                        </th>
                        <th
                          style={{
                            padding: "10px",
                            borderBottom: `1px solid ${theme.borderLight}`,
                          }}
                        >
                          Equation (with Minterms)
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {equationRows.map((row, index) => {
                        const eqText = row.resultObj
                          ? row.resultObj.equation
                          : "";
                        const selectedRowMatch = equationRows.find(
                          (r) => r.inputName === selectedTarget
                        );
                        const selectedBit = selectedRowMatch
                          ? selectedRowMatch.bit
                          : null;

                        return (
                          <tr
                            key={index}
                            style={{
                              borderBottom: `1px solid ${theme.borderLight}`,
                              background:
                                selectedTarget === row.inputName
                                  ? theme.accentBg
                                  : "transparent",
                            }}
                            onClick={() => setSelectedTarget(row.inputName)}
                          >
                            {row.isFirst && (
                              <td
                                rowSpan={
                                  ffType === "JK" || ffType === "SR"
                                    ? row.bit === "Out"
                                      ? 1
                                      : 2
                                    : 1
                                }
                                style={{
                                  borderRight: `1px solid ${theme.borderLight}`,
                                  verticalAlign: "middle",
                                  fontWeight: "bold",
                                  backgroundColor:
                                    selectedBit === row.bit
                                      ? theme.accentBg
                                      : "transparent",
                                  transition: "background-color 0.2s",
                                }}
                              >
                                {row.bit === "Out"
                                  ? "Output"
                                  : `FF for ${row.bit}`}
                              </td>
                            )}
                            <td
                              style={{
                                padding: "10px",
                                borderRight: `1px solid ${theme.borderLight}`,
                                fontWeight: "bold",
                                fontSize: "16px",
                                color:
                                  selectedTarget === row.inputName
                                    ? "#1890ff"
                                    : theme.textMain,
                              }}
                            >
                              {row.inputName}
                            </td>
                            <td
                              style={{ padding: "10px", textAlign: "center" }}
                            >
                              <div
                                style={{
                                  color: theme.textSecondary,
                                  fontSize: "12px",
                                  marginBottom: "4px",
                                }}
                              >
                                {row.min || "Waiting to generate..."}
                              </div>
                              <div
                                style={{
                                  color: "#1890ff",
                                  fontFamily: "monospace",
                                  fontSize: "18px",
                                  fontWeight: "bold",
                                }}
                              >
                                {eqText ? `${row.inputName} = ${eqText}` : ""}
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            <div
              style={{
                flex: 1,
                minWidth: 0,
                overflowX: "auto",
                border: `1px solid ${theme.output1Border}`,
                padding: "20px",
                borderRadius: "5px",
                background: theme.bgPanel,
                display: "flex",
                justifyContent: "center",
                alignItems: "center",
              }}
            >
              {selectedTarget &&
              targetsData[selectedTarget] &&
              Object.keys(equationsData).length > 0 ? (
                <KMapRenderer
                  targetName={selectedTarget}
                  numVars={requiredBits + 1}
                  ones={targetsData[selectedTarget].ones}
                  dcs={targetsData[selectedTarget].dcs}
                  resultObj={equationsData[selectedTarget]}
                  isDarkMode={isDarkMode}
                  varNames={generatedConfig.varNames}
                />
              ) : (
                <div
                  style={{
                    color: theme.textSecondary,
                    alignSelf: "center",
                    textAlign: "center",
                  }}
                >
                  Please click on an equation row on the left to display its
                  K-Map.
                </div>
              )}
            </div>
          </div>

          <div
            style={{
              width: "100%",
              border: `1px solid ${theme.output2Border}`,
              borderRadius: "5px",
              background: theme.output2Bg,
              display: "flex",
              flexDirection: "column",
              flexShrink: 0,
              minWidth: 0,
            }}
          >
            <div
              style={{
                padding: "15px 20px",
                borderBottom: `1px solid ${theme.output2Border}`,
              }}
            >
              <h3
                style={{
                  margin: "0",
                  color: theme.output2Text,
                  fontSize: "16px",
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                }}
              >
                <span>OUTPUT 2: QUINE-MCCLUSKEY PROCESS</span>
                {Object.keys(equationsData).length > 0 && (
                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: "8px",
                    }}
                  >
                    <span
                      style={{
                        fontSize: "14px",
                        color: theme.textSecondary,
                        fontWeight: "normal",
                      }}
                    >
                      Select Equation:
                    </span>
                    <select
                      value={selectedTarget || ""}
                      onChange={(e) => setSelectedTarget(e.target.value)}
                      style={{
                        padding: "4px 8px",
                        borderRadius: "4px",
                        border: `1px solid ${theme.border}`,
                        background: theme.bgPanel,
                        color: theme.textMain,
                        fontWeight: "bold",
                        cursor: "pointer",
                        outline: "none",
                      }}
                    >
                      {equationRows.map((row) => (
                        <option key={row.inputName} value={row.inputName}>
                          {row.inputName}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </h3>
            </div>
            <div style={{ padding: "20px", overflowX: "auto" }}>
              {selectedTarget &&
              targetsData[selectedTarget] &&
              Object.keys(equationsData).length > 0 ? (
                <QmStepViewer
                  targetName={selectedTarget}
                  qmSteps={equationsData[selectedTarget].qmSteps}
                  ones={targetsData[selectedTarget].ones}
                  isDarkMode={isDarkMode}
                  equation={equationsData[selectedTarget].equation}
                />
              ) : (
                <div
                  style={{
                    color: theme.textSecondary,
                    textAlign: "center",
                    padding: "20px",
                  }}
                >
                  Please click on OUTPUT 1 at the top or the drop-down menu to
                  view the simplification process.
                </div>
              )}
            </div>
          </div>

          <div
            style={{
              width: "100%",
              border: `1px solid ${theme.output3Border}`,
              borderRadius: "5px",
              background: theme.output3Bg,
              display: "flex",
              flexDirection: "column",
              flexShrink: 0,
              minWidth: 0,
            }}
          >
            <div
              style={{
                padding: "15px 20px",
                borderBottom: `1px solid ${theme.output3Border}`,
              }}
            >
              <h3 style={{ margin: "0", color: "#52c41a", fontSize: "16px" }}>
                OUTPUT 3: SEQUENTIAL CIRCUIT DIAGRAM
              </h3>
            </div>
            <div style={{ flexGrow: 1, minHeight: "650px", overflowX: "auto" }}>
              <CircuitRenderer
                ffType={ffType}
                numVars={requiredBits}
                equationsData={equationsData}
                appSettings={appSettings}
                inputName={generatedConfig.inputName}
                outputName={generatedConfig.outputName}
                stateVarConv={generatedConfig.stateVarConv}
              />
            </div>
          </div>
        </div>
      </main>

      {/* -------------------- 底部固定控制列 -------------------- */}
      <footer
        style={{
          height: "70px",
          borderTop: `2px solid ${theme.borderLight}`,
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          padding: "0 40px",
          background: theme.footerBg,
          boxShadow: "0 -2px 10px rgba(0,0,0,0.1)",
          zIndex: 1000,
          flexShrink: 0,
        }}
      >
        <div style={{ flex: 1, display: "flex", justifyContent: "flex-start" }}>
          <button
            onClick={() => setShowSettings(true)}
            style={{
              padding: "10px 20px",
              background: theme.bgPanel,
              border: `1px solid ${theme.border}`,
              borderRadius: "6px",
              fontSize: "15px",
              cursor: "pointer",
              display: "flex",
              alignItems: "center",
              gap: "8px",
              fontWeight: "bold",
              color: theme.textSecondary,
            }}
          >
            <span>⚙️</span> Settings
          </button>
        </div>
        <div style={{ display: "flex", gap: "15px", justifyContent: "center" }}>
          <button
            onClick={handleGenerate}
            style={{
              padding: "12px 40px",
              background: "#52c41a",
              color: "white",
              borderRadius: "6px",
              border: "none",
              fontSize: "16px",
              fontWeight: "bold",
              cursor: "pointer",
              boxShadow: "0 2px 0 rgba(0,0,0,0.04)",
            }}
          >
            GENERATE
          </button>
          <button
            onClick={handleExportReport}
            style={{
              padding: "12px 30px",
              background: theme.bgPanel,
              border: `1px solid ${theme.border}`,
              borderRadius: "6px",
              fontSize: "16px",
              cursor: "pointer",
              display: "flex",
              alignItems: "center",
              gap: "8px",
              fontWeight: "bold",
              color: theme.textMain,
            }}
          >
            <span>📄</span> Export Report
          </button>
        </div>
        <div
          style={{
            flex: 1,
            display: "flex",
            justifyContent: "flex-end",
            alignItems: "center",
            gap: "20px",
          }}
        >
          <button
            onClick={() => setShowAbout(true)}
            style={{
              padding: "10px 20px",
              background: theme.bgPanel,
              border: `1px solid ${theme.border}`,
              borderRadius: "6px",
              fontSize: "15px",
              cursor: "pointer",
              display: "flex",
              alignItems: "center",
              gap: "8px",
              fontWeight: "bold",
              color: theme.textSecondary,
            }}
          >
            <span>ℹ️</span> About
          </button>
          <span
            style={{
              fontSize: "16px",
              fontWeight: "bold",
              color: theme.textSecondary,
              letterSpacing: "1px",
            }}
          >
            1120701 鄭惟仁
          </span>
        </div>
      </footer>

      {/* ==================== Welcome Modal 視窗 ==================== */}
      {showWelcome && (
        <div
          style={{
            position: "fixed",
            top: 0,
            left: 0,
            width: "100vw",
            height: "100vh",
            background: "rgba(0,0,0,0.8)",
            zIndex: 4000,
            display: "flex",
            justifyContent: "center",
            alignItems: "center",
            backdropFilter: "blur(5px)",
          }}
        >
          <div
            style={{
              background: theme.bgPanel,
              padding: "40px",
              borderRadius: "12px",
              width: "550px",
              boxShadow: "0 10px 30px rgba(0,0,0,0.3)",
              border: `1px solid ${theme.border}`,
              color: theme.textMain,
              textAlign: "center",
            }}
          >
            <h2
              style={{
                color: "#1890ff",
                marginBottom: "15px",
                letterSpacing: "1px",
                fontSize: "24px",
                lineHeight: "1.4",
              }}
            >
              Welcome to <br /> Sequential Circuit Design Automation System
            </h2>
            <div
              style={{
                color: theme.textSecondary,
                fontSize: "16px",
                lineHeight: "1.8",
                marginBottom: "30px",
                background: theme.inputBg,
                padding: "20px",
                borderRadius: "8px",
                border: `1px solid ${theme.borderLight}`,
                textAlign: "left",
              }}
            >
              Simply complete the{" "}
              <strong style={{ color: theme.textMain }}>
                State Table and settings
              </strong>{" "}
              on the left panel, then click{" "}
              <strong style={{ color: "#52c41a" }}>'GENERATE'</strong> to
              create:
              <br />
              <br />
              <span style={{ marginLeft: "10px" }}>
                ✅ Simplified Boolean Equations
              </span>
              <br />
              <span style={{ marginLeft: "10px" }}>
                ✅ K-Maps & Quine-McCluskey Simplification Steps
              </span>
              <br />
              <span style={{ marginLeft: "10px" }}>
                ✅ Interactive Logic Circuit Diagram
              </span>
              <br />
              <br />
              <div style={{ textAlign: "center", fontSize: "14px" }}>
                💡 Click{" "}
                <strong style={{ color: theme.textMain }}>'About'</strong> in
                the bottom right corner for more features and instructions.
              </div>
            </div>
            <button
              onClick={() => setShowWelcome(false)}
              style={{
                padding: "12px 40px",
                cursor: "pointer",
                background: "#1890ff",
                color: "#fff",
                border: "none",
                borderRadius: "6px",
                fontWeight: "bold",
                fontSize: "18px",
                boxShadow: "0 4px 10px rgba(24, 144, 255, 0.3)",
                transition: "all 0.2s",
              }}
            >
              Enter System
            </button>
          </div>
        </div>
      )}

      {/* ==================== 彈出視窗：About 面板 ==================== */}
      {showAbout && (
        <div
          style={{
            position: "fixed",
            top: 0,
            left: 0,
            width: "100vw",
            height: "100vh",
            background: "rgba(0,0,0,0.6)",
            zIndex: 3000,
            display: "flex",
            justifyContent: "center",
            alignItems: "center",
          }}
        >
          <div
            style={{
              background: theme.bgPanel,
              padding: "30px",
              borderRadius: "8px",
              width: "650px",
              maxHeight: "85vh",
              overflowY: "auto",
              boxShadow: "0 4px 15px rgba(0,0,0,0.2)",
              border: `1px solid ${theme.border}`,
              color: theme.textMain,
            }}
          >
            <h2
              style={{
                textAlign: "center",
                color: "#1890ff",
                marginBottom: "5px",
                letterSpacing: "1px",
              }}
            >
              Sequential Circuit Design Automation System
            </h2>
            <div
              style={{
                textAlign: "center",
                color: theme.textSecondary,
                marginBottom: "20px",
                fontSize: "14px",
              }}
            >
              Created by 1120701 鄭惟仁 | Release Date: 2026.06.26
            </div>

            <div
              style={{
                background: theme.dangerBg,
                color: theme.dangerText,
                padding: "12px",
                borderRadius: "4px",
                marginBottom: "20px",
                fontSize: "14px",
                fontWeight: "bold",
                textAlign: "center",
                border: `1px solid ${theme.dangerBorder || "#ff4d4f"}`,
              }}
            >
              💡 Note: Any modification to the inputs will clear all outputs.{" "}
              <br />
              Please click "GENERATE" again to update the results.
            </div>

            <h3
              style={{
                borderBottom: `2px solid ${theme.borderLight}`,
                paddingBottom: "8px",
                color: theme.textMain,
                marginBottom: "15px",
              }}
            >
              Features & Functions
            </h3>

            <div
              style={{
                marginLeft: "10px",
                fontSize: "14px",
                lineHeight: "1.7",
              }}
            >
              <h4 style={{ color: "#52c41a", margin: "10px 0 5px 0" }}>
                📌 Inputs
              </h4>
              <ul style={{ margin: "0 0 15px 20px", padding: 0 }}>
                <li>
                  Customizable variables with 3 state variable naming
                  conventions.
                </li>
                <li>
                  3 ways to input the State Table: Manual Input, Load Example,
                  or Import Excel.
                </li>
                <li>
                  Built-in error prevention in the State Table. Invalid entries
                  trigger a warning and are blocked.
                </li>
              </ul>

              <h4 style={{ color: "#1890ff", margin: "10px 0 5px 0" }}>
                📌 OUTPUT 1: EQUATIONS
              </h4>
              <ul style={{ margin: "0 0 15px 20px", padding: 0 }}>
                <li>
                  Displays the Equation and Minterms for each Flip-Flop input.
                </li>
                <li>
                  Click a specific Equation to instantly display its K-Map on
                  the right.
                </li>
                <li>
                  K-Map groupings are color-coded for intuitive understanding.
                </li>
              </ul>

              <h4 style={{ color: "#fa8c16", margin: "10px 0 5px 0" }}>
                📌 OUTPUT 2: QUINE-MCCLUSKEY PROCESS
              </h4>
              <ul style={{ margin: "0 0 15px 20px", padding: 0 }}>
                <li>
                  Select an equation from the top-right dropdown. Both Output 1
                  & 2 will synchronize.
                </li>
                <li>
                  Displays the complete 3-step mathematical derivation of the
                  Quine-McCluskey algorithm.
                </li>
              </ul>

              <h4 style={{ color: "#52c41a", margin: "10px 0 5px 0" }}>
                📌 OUTPUT 3: SEQUENTIAL CIRCUIT DIAGRAM
              </h4>
              <ul style={{ margin: "0 0 15px 20px", padding: 0 }}>
                <li>
                  The circuit diagram displays the complete system topology and
                  remains unchanged regardless of the selected equation.
                </li>
                <li>
                  Includes controls to zoom in/out, reset, and expand to
                  fullscreen.
                </li>
                <li>
                  Hover over any wire to highlight all paths of that variable.
                </li>
                <li>Click on a wire to pin the highlight.</li>
                <li>Customizable tracking colors via the color picker.</li>
                <li>
                  Hover or click on the variables in the Equations below the
                  diagram to highlight their corresponding wires.
                </li>
              </ul>

              <h4 style={{ color: theme.textMain, margin: "10px 0 5px 0" }}>
                ⚙️ Settings
              </h4>
              <ul style={{ margin: "0 0 15px 20px", padding: 0 }}>
                <li>Toggle Dark Mode.</li>
                <li>
                  Customize grid background, wire thickness, and Flip-Flop clock
                  edge (Rising/Falling).
                </li>
              </ul>
            </div>

            <div
              style={{
                marginTop: "25px",
                paddingTop: "15px",
                borderTop: `1px solid ${theme.borderLight}`,
                fontSize: "13px",
                color: theme.textSecondary,
                textAlign: "center",
                lineHeight: "1.6",
              }}
            >
              Acknowledgments: Thanks to CodeSandbox for the platform and Gemini
              for the guidance in designing this system.
            </div>

            <div style={{ textAlign: "center", marginTop: "25px" }}>
              <button
                onClick={() => setShowAbout(false)}
                style={{
                  padding: "10px 35px",
                  cursor: "pointer",
                  background: "#1890ff",
                  color: "#fff",
                  border: "none",
                  borderRadius: "4px",
                  fontWeight: "bold",
                  fontSize: "16px",
                  boxShadow: "0 2px 4px rgba(0,0,0,0.2)",
                }}
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ==================== 彈出視窗：Settings 面板 ==================== */}
      {showSettings && (
        <div
          style={{
            position: "fixed",
            top: 0,
            left: 0,
            width: "100vw",
            height: "100vh",
            background: "rgba(0,0,0,0.6)",
            zIndex: 2000,
            display: "flex",
            justifyContent: "center",
            alignItems: "center",
          }}
        >
          <div
            style={{
              background: theme.bgPanel,
              padding: "25px",
              borderRadius: "8px",
              width: "420px",
              boxShadow: "0 4px 15px rgba(0,0,0,0.2)",
              border: `1px solid ${theme.border}`,
              color: theme.textMain,
            }}
          >
            <h3
              style={{
                margin: "0 0 10px 0",
                display: "flex",
                alignItems: "center",
                gap: "8px",
              }}
            >
              <span>⚙️</span> Settings
            </h3>

            <h4
              style={{
                color: theme.textSecondary,
                borderBottom: `1px solid ${theme.borderLight}`,
                paddingBottom: "5px",
                marginTop: "15px",
              }}
            >
              🎨 Visual & Appearance Settings
            </h4>
            <div
              style={{
                padding: "10px 0",
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
              }}
            >
              <span style={{ fontWeight: "bold" }}>Dark Mode</span>
              <input
                type="checkbox"
                checked={appSettings.isDarkMode}
                onChange={(e) =>
                  setAppSettings({
                    ...appSettings,
                    isDarkMode: e.target.checked,
                  })
                }
                style={{ width: "18px", height: "18px", cursor: "pointer" }}
              />
            </div>
            <div
              style={{
                padding: "10px 0",
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
              }}
            >
              <span style={{ fontWeight: "bold" }}>Show Grid</span>
              <input
                type="checkbox"
                checked={appSettings.showGrid}
                onChange={(e) =>
                  setAppSettings({ ...appSettings, showGrid: e.target.checked })
                }
                style={{ width: "18px", height: "18px", cursor: "pointer" }}
              />
            </div>
            <div
              style={{
                padding: "10px 0",
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
              }}
            >
              <span style={{ fontWeight: "bold" }}>Wire Thickness</span>
              <select
                value={appSettings.wireThickness}
                onChange={(e) =>
                  setAppSettings({
                    ...appSettings,
                    wireThickness: Number(e.target.value),
                  })
                }
                style={{
                  padding: "4px 8px",
                  background: theme.inputBg,
                  color: theme.textMain,
                  border: `1px solid ${theme.border}`,
                  borderRadius: "4px",
                }}
              >
                <option value={1}>Thin (1px)</option>
                <option value={2}>Standard (2px)</option>
                <option value={3}>Bold (3px)</option>
                <option value={4}>Thick (4px)</option>
              </select>
            </div>

            <h4
              style={{
                color: theme.textSecondary,
                borderBottom: `1px solid ${theme.borderLight}`,
                paddingBottom: "5px",
                marginTop: "15px",
              }}
            >
              ⬆️⬇️ Flip-Flop Trigger
            </h4>
            <div
              style={{
                padding: "10px 0",
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
              }}
            >
              <span style={{ fontWeight: "bold" }}>Clock Edge</span>
              <select
                value={appSettings.clockEdge}
                onChange={(e) =>
                  setAppSettings({ ...appSettings, clockEdge: e.target.value })
                }
                style={{
                  padding: "4px 8px",
                  background: theme.inputBg,
                  color: theme.textMain,
                  border: `1px solid ${theme.border}`,
                  borderRadius: "4px",
                }}
              >
                <option value="Rising">Rising Edge</option>
                <option value="Falling">Falling Edge</option>
              </select>
            </div>

            <div style={{ textAlign: "right", marginTop: "25px" }}>
              <button
                onClick={() => setShowSettings(false)}
                style={{
                  padding: "8px 25px",
                  cursor: "pointer",
                  background: "#1890ff",
                  color: "#fff",
                  border: "none",
                  borderRadius: "4px",
                  fontWeight: "bold",
                  fontSize: "16px",
                }}
              >
                OK
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ==================== 彈出視窗：Excel 匯入提醒 ==================== */}
      {showExcelModal && (
        <div
          style={{
            position: "fixed",
            top: 0,
            left: 0,
            width: "100vw",
            height: "100vh",
            background: "rgba(0,0,0,0.6)",
            zIndex: 3000,
            display: "flex",
            justifyContent: "center",
            alignItems: "center",
          }}
        >
          <div
            style={{
              background: theme.bgPanel,
              padding: "25px",
              borderRadius: "8px",
              width: "420px",
              boxShadow: "0 4px 15px rgba(0,0,0,0.2)",
              border: `1px solid ${theme.border}`,
              color: theme.textMain,
              textAlign: "center",
            }}
          >
            <h3 style={{ margin: "0 0 15px 0" }}>📂 Excel Import Reminder</h3>
            <p
              style={{
                marginBottom: "25px",
                lineHeight: "1.6",
                color: theme.textSecondary,
              }}
            >
              Please ensure the first row of the file contains the following
              headers:
              <br />
              <strong style={{ color: theme.textMain, fontSize: "16px" }}>
                [ Present | Input var | Next | Output var ]
              </strong>
              <br />
            </p>
            <div
              style={{ display: "flex", justifyContent: "center", gap: "10px" }}
            >
              <label
                style={{
                  padding: "10px 15px",
                  cursor: "pointer",
                  background: "#52c41a",
                  color: "#fff",
                  border: "none",
                  borderRadius: "4px",
                  fontWeight: "bold",
                }}
              >
                Import
                <input
                  type="file"
                  accept=".xlsx, .xls, .csv"
                  style={{ display: "none" }}
                  onChange={(e) => {
                    handleExcelImport(e);
                    setShowExcelModal(false);
                  }}
                />
              </label>
              <button
                onClick={downloadExcelTemplate}
                style={{
                  padding: "10px 15px",
                  cursor: "pointer",
                  background: "#1890ff",
                  color: "#fff",
                  border: "none",
                  borderRadius: "4px",
                  fontWeight: "bold",
                }}
              >
                Download Template
              </button>
            </div>
            <div style={{ marginTop: "15px", textAlign: "right" }}>
              <button
                onClick={() => setShowExcelModal(false)}
                style={{
                  padding: "6px 12px",
                  background: "transparent",
                  border: "none",
                  color: theme.textSecondary,
                  cursor: "pointer",
                  fontWeight: "bold",
                }}
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ==================== 彈出視窗：匯出 PDF 讀取中 ==================== */}
      {isExporting && (
        <div
          style={{
            position: "fixed",
            top: 0,
            left: 0,
            width: "100vw",
            height: "100vh",
            background: "rgba(0,0,0,0.8)",
            zIndex: 9999,
            display: "flex",
            flexDirection: "column",
            justifyContent: "center",
            alignItems: "center",
            color: "#fff",
          }}
        >
          <div
            style={{
              fontSize: "40px",
              marginBottom: "20px",
              animation: "spin 2s linear infinite",
            }}
          >
            ⏳
          </div>
          <h2 style={{ margin: 0, letterSpacing: "2px" }}>
            Generating PDF ...
          </h2>
          <p style={{ marginTop: "10px", color: "#ccc" }}>
            Please wait, this may take a few seconds.
          </p>
        </div>
      )}

      {/* =====================================================================
          PDF 報告
          ===================================================================== */}
      {isExporting && (
        <div
          style={{
            position: "absolute",
            top: 0,
            left: "-3000px",
            width: 1123,
            zIndex: -100,
          }}
        >
          {/* 第 1 頁：輸入資訊與狀態表 */}
          <div
            className="pdf-page"
            style={{
              width: 1123,
              height: 794,
              padding: "50px",
              background: "#fff",
              color: "#000",
              boxSizing: "border-box",
            }}
          >
            <h1
              style={{
                textAlign: "center",
                marginBottom: "30px",
                fontSize: "32px",
              }}
            >
              Sequential Logic Circuit Report
            </h1>
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                marginBottom: "30px",
                fontSize: "18px",
                fontWeight: "bold",
              }}
            >
              <div>Model Type: {modelType}</div>
              <div>Flip-Flop Type: {ffType}</div>
              <div>States: {numStates}</div>
            </div>

            <h3
              style={{
                fontSize: "20px",
                borderBottom: "2px solid #ccc",
                paddingBottom: "10px",
              }}
            >
              State Table
            </h3>
            <div style={{ display: "flex", gap: "40px", marginTop: "20px" }}>
              {chunkArray(stateTable, 16).map((chunk, idx) => (
                <table
                  key={idx}
                  style={{
                    flex: 1,
                    borderCollapse: "collapse",
                    textAlign: "center",
                    fontSize: "14px",
                  }}
                >
                  <thead style={{ background: "#f0f0f0" }}>
                    <tr>
                      <th style={{ border: "1px solid #ccc", padding: "8px" }}>
                        Present
                      </th>
                      <th style={{ border: "1px solid #ccc", padding: "8px" }}>
                        {generatedConfig.inputName}
                      </th>
                      <th style={{ border: "1px solid #ccc", padding: "8px" }}>
                        Next
                      </th>
                      <th style={{ border: "1px solid #ccc", padding: "8px" }}>
                        {generatedConfig.outputName}
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {chunk.map((row) => (
                      <tr key={row.id}>
                        <td
                          style={{ border: "1px solid #ccc", padding: "8px" }}
                        >
                          {row.presentState}
                        </td>
                        <td
                          style={{ border: "1px solid #ccc", padding: "8px" }}
                        >
                          {row.inputX}
                        </td>
                        <td
                          style={{ border: "1px solid #ccc", padding: "8px" }}
                        >
                          {row.nextState}
                        </td>
                        <td
                          style={{ border: "1px solid #ccc", padding: "8px" }}
                        >
                          {row.outputZ}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ))}
            </div>
          </div>

          {/* 第 2 頁：方程式表格 與 Output Z 的 K-Map */}
          <div
            className="pdf-page"
            style={{
              width: 1123,
              height: 794,
              padding: "50px",
              background: "#fff",
              color: "#000",
              boxSizing: "border-box",
              display: "flex",
              flexDirection: "column",
            }}
          >
            <h2
              style={{
                fontSize: "24px",
                borderBottom: "2px solid #ccc",
                paddingBottom: "10px",
                marginBottom: "30px",
              }}
            >
              Equations & Output K-Map
            </h2>
            <div style={{ display: "flex", gap: "40px", flex: 1 }}>
              <div style={{ flex: 1 }}>
                <table
                  style={{
                    width: "100%",
                    borderCollapse: "collapse",
                    textAlign: "center",
                    fontSize: "14px",
                  }}
                >
                  <thead style={{ background: "#f0f0f0" }}>
                    <tr>
                      <th style={{ border: "1px solid #ccc", padding: "10px" }}>
                        Flip-Flop
                      </th>
                      <th style={{ border: "1px solid #ccc", padding: "10px" }}>
                        Input
                      </th>
                      <th style={{ border: "1px solid #ccc", padding: "10px" }}>
                        Equation
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {equationRows.map((row, idx) => (
                      <tr key={idx}>
                        {row.isFirst && (
                          <td
                            rowSpan={
                              ffType === "JK" || ffType === "SR"
                                ? row.bit === "Out"
                                  ? 1
                                  : 2
                                : 1
                            }
                            style={{
                              border: "1px solid #ccc",
                              padding: "10px",
                              fontWeight: "bold",
                            }}
                          >
                            {row.bit === "Out" ? "Output" : `FF for ${row.bit}`}
                          </td>
                        )}
                        <td
                          style={{
                            border: "1px solid #ccc",
                            padding: "10px",
                            fontWeight: "bold",
                          }}
                        >
                          {row.inputName}
                        </td>
                        <td
                          style={{
                            border: "1px solid #ccc",
                            padding: "10px",
                            fontFamily: "monospace",
                            fontSize: "16px",
                          }}
                        >
                          {row.resultObj ? row.resultObj.equation : "0"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div
                style={{
                  flex: 1,
                  display: "flex",
                  flexDirection: "column",
                  alignItems: "center",
                  justifyContent: "flex-start",
                  paddingTop: "20px",
                }}
              >
                <KMapRenderer
                  targetName={generatedConfig.outputName}
                  numVars={requiredBits + 1}
                  ones={targetsData[generatedConfig.outputName]?.ones || []}
                  dcs={targetsData[generatedConfig.outputName]?.dcs || []}
                  resultObj={equationsData[generatedConfig.outputName]}
                  isDarkMode={false}
                  varNames={generatedConfig.varNames}
                />
              </div>
            </div>
            <div
              style={{
                textAlign: "center",
                fontSize: "14px",
                color: "#666",
                marginTop: "20px",
                fontWeight: "bold",
              }}
            >
              Note: K-maps for the remaining variables are provided on page 4
              and later.
            </div>
          </div>

          {/* 第 3 頁：電路圖 */}
          {(() => {
            const reportStartX = 450;
            const reportGapX = 550;
            const reportCanvasW = Math.max(
              1200,
              reportStartX + requiredBits * reportGapX + 300
            );
            return (
              <div
                className="pdf-page"
                style={{
                  width: reportCanvasW,
                  padding: "40px",
                  background: "#fff",
                  color: "#000",
                  boxSizing: "border-box",
                  display: "flex",
                  flexDirection: "column",
                }}
              >
                <h2
                  style={{
                    fontSize: "24px",
                    borderBottom: "2px solid #ccc",
                    paddingBottom: "10px",
                    margin: "0 0 20px 0",
                  }}
                >
                  Circuit Diagram
                </h2>
                <div
                  style={{
                    position: "relative",
                    border: "1px solid #ccc",
                    width: "100%",
                  }}
                >
                  <CircuitRenderer
                    ffType={ffType}
                    numVars={requiredBits}
                    equationsData={equationsData}
                    appSettings={{ ...appSettings, isDarkMode: false }}
                    inputName={generatedConfig.inputName}
                    outputName={generatedConfig.outputName}
                    stateVarConv={generatedConfig.stateVarConv}
                    isReportMode={true}
                  />
                </div>
              </div>
            );
          })()}

          {/* 第 4 頁起：其他變數的 K-Maps */}
          {chunkArray(kmapVars, 2).map((chunk, pIdx) => (
            <div
              className="pdf-page"
              key={`kmap-page-${pIdx}`}
              style={{
                width: 1123,
                height: 794,
                padding: "50px",
                background: "#fff",
                color: "#000",
                boxSizing: "border-box",
                display: "flex",
                gap: "40px",
              }}
            >
              {chunk.map((v) => (
                <div
                  key={v}
                  style={{
                    flex: 1,
                    display: "flex",
                    flexDirection: "column",
                    alignItems: "center",
                    justifyContent: "center",
                  }}
                >
                  <KMapRenderer
                    targetName={v}
                    numVars={requiredBits + 1}
                    ones={targetsData[v]?.ones || []}
                    dcs={targetsData[v]?.dcs || []}
                    resultObj={equationsData[v]}
                    isDarkMode={false}
                    varNames={generatedConfig.varNames}
                  />
                  <div
                    style={{
                      marginTop: "20px",
                      fontSize: "20px",
                      fontWeight: "bold",
                      fontFamily: "monospace",
                      color: "#1890ff",
                    }}
                  >
                    {v} = {equationsData[v]?.equation || "0"}
                  </div>
                </div>
              ))}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
