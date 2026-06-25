import React, { useState, useRef } from "react";
import { getStateVarName, getFfInputName } from "./App";

export default function CircuitRenderer({
  ffType,
  numVars,
  equationsData,
  appSettings,
  inputName = "X",
  outputName = "Z",
  stateVarConv = "Q",
  isReportMode = false,
}) {
  const [scale, setScale] = useState(1);
  const svgRef = useRef(null);
  const containerRef = useRef(null);

  const [hoveredNet, setHoveredNet] = useState(null);
  const [pinnedNet, setPinnedNet] = useState(null);
  const [highlightColor, setHighlightColor] = useState("#f813fb");
  const activeNet = hoveredNet || pinnedNet;

  const { isDarkMode, showGrid, wireThickness, clockEdge } = appSettings;
  const strokeW = wireThickness;

  const theme = {
    bg: isDarkMode ? "#1e1e1e" : "#fdfdfd",
    text: isDarkMode ? "#e0e0e0" : "#333",
    textSecondary: isDarkMode ? "#aaa" : "#666",
    wire: isDarkMode ? "#aaa" : "#333",
    gateBg: isDarkMode ? "#2d2d2d" : "#fff",
    grid: isDarkMode ? "#333" : "#e8e8e8",
    panelBg: isDarkMode ? "#252525" : "#fff",
    border: isDarkMode ? "#444" : "#ccc",
  };

  if (!equationsData || Object.keys(equationsData).length === 0) {
    return (
      <div
        style={{
          height: "100%",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          color: theme.text,
        }}
      >
        Please click "GENERATE" below to generate the equations, and the circuit
        diagram will be drawn automatically.
      </div>
    );
  }

  const ffW = 120;
  const ffH = 200;
  const startX = 450;
  const gapX = 550;
  const ffY = 150;
  const canvasW = Math.max(1200, startX + numVars * gapX + 300);

  const hLines = [];
  const vLines = [];
  const logicGates = [];
  const labels = [];
  const dots = [];

  const usedVars = new Set();
  const activeKeys = [outputName];
  for (let i = 0; i < numVars; i++) {
    const svName = getStateVarName(i, numVars, stateVarConv);
    if (ffType === "JK" || ffType === "SR") {
      const p1 = ffType === "JK" ? "J" : "S";
      const p2 = ffType === "JK" ? "K" : "R";
      activeKeys.push(getFfInputName(ffType, p1, svName));
      activeKeys.push(getFfInputName(ffType, p2, svName));
    } else {
      activeKeys.push(getFfInputName(ffType, ffType, svName));
    }
  }

  activeKeys.forEach((key) => {
    const obj = equationsData[key];
    if (!obj || !obj.equation || obj.equation === "0" || obj.equation === "1")
      return;
    obj.equation
      .split("+")
      .map((t) =>
        t
          .trim()
          .split("·")
          .map((v) => v.trim())
      )
      .flat()
      .forEach((v) => usedVars.add(v));
  });

  const topY = { [inputName]: 40 };
  if (usedVars.has(`${inputName}'`)) topY[`${inputName}'`] = 70;

  const bottomY = {};
  let currY = ffY + ffH + 40;
  for (let i = numVars - 1; i >= 0; i--) {
    const svName = getStateVarName(i, numVars, stateVarConv);
    if (usedVars.has(svName)) {
      bottomY[svName] = currY;
      currY += 20;
    }
    if (usedVars.has(`${svName}'`)) {
      bottomY[`${svName}'`] = currY;
      currY += 20;
    }
  }
  const clkY = currY + 30;
  const canvasH = Math.max(750, clkY + 60);

  const netBounds = {};
  const registerNet = (vName, xPos) => {
    if (!netBounds[vName]) netBounds[vName] = [];
    netBounds[vName].push(xPos);
  };

  const usedVTracks = new Set();
  const getFreeVTrack = (preferredX) => {
    let x = preferredX;
    while (usedVTracks.has(x)) x -= 12;
    usedVTracks.add(x);
    return x;
  };

  const addHWire = (x1, x2, y, net) =>
    hLines.push({ x1: Math.min(x1, x2), x2: Math.max(x1, x2), y, net });
  const addVWire = (x, y1, y2, net) =>
    vLines.push({ x, y1: Math.min(y1, y2), y2: Math.max(y1, y2), net });

  const getTextColor = (net, defaultColor = theme.text) => {
    if (Array.isArray(net))
      return net.includes(activeNet) ? highlightColor : defaultColor;
    return activeNet === net ? highlightColor : defaultColor;
  };

  const ffList = Array.from({ length: numVars }, (_, i) => numVars - 1 - i);
  const lastFfX = startX + (numVars - 1) * gapX;

  const tapTracks = {};
  const varOrigins = {};
  ffList.forEach((qIndex, idx) => {
    const xPos = startX + idx * gapX;
    const svName = getStateVarName(qIndex, numVars, stateVarConv);
    if (usedVars.has(svName)) {
      tapTracks[svName] = getFreeVTrack(xPos + ffW + 20);
      varOrigins[svName] = { x: tapTracks[svName], y: ffY + 30 };
    }
    if (usedVars.has(`${svName}'`)) {
      tapTracks[`${svName}'`] = getFreeVTrack(xPos + ffW + 40);
      varOrigins[`${svName}'`] = {
        x: tapTracks[`${svName}'`],
        y: ffY + ffH - 30,
      };
    }
  });

  const busStartX = 40;
  registerNet(inputName, busStartX);
  labels.push(
    <text
      key={`lbl-${inputName}`}
      x="25"
      y={topY[inputName] + 5}
      fontWeight="bold"
      fontSize="16"
      fill={getTextColor(inputName)}
    >
      {inputName}
    </text>
  );

  if (usedVars.has(`${inputName}'`)) {
    const dropX = 80;
    usedVTracks.add(dropX);
    addVWire(dropX, topY[inputName], topY[`${inputName}'`], inputName);
    registerNet(inputName, dropX);
    addHWire(dropX, 105, topY[`${inputName}'`], inputName);

    logicGates.push(
      <g key="not-in" transform={`translate(115, ${topY[`${inputName}'`]})`}>
        <path
          d="M -10 -10 L 10 0 L -10 10 Z"
          fill={theme.gateBg}
          stroke={theme.wire}
          strokeWidth={strokeW}
        />
        <circle
          cx="14"
          cy="0"
          r="4"
          fill={theme.gateBg}
          stroke={theme.wire}
          strokeWidth={strokeW}
        />
      </g>
    );

    const outX = 160;
    addHWire(133, outX, topY[`${inputName}'`], `${inputName}'`);
    registerNet(`${inputName}'`, outX);
    const dashLength = 30;
    logicGates.push(
      <line
        key="dash-in-inv"
        x1={outX}
        y1={topY[`${inputName}'`]}
        x2={outX}
        y2={topY[`${inputName}'`] + dashLength}
        stroke={activeNet === `${inputName}'` ? highlightColor : theme.wire}
        strokeWidth={strokeW}
        strokeDasharray="4 4"
      />
    );
    labels.push(
      <text
        key="lbl-in-inv"
        x={outX}
        y={topY[`${inputName}'`] + dashLength + 15}
        textAnchor="middle"
        fontWeight="bold"
        fontSize="16"
        fill={getTextColor(`${inputName}'`)}
      >
        {inputName}'
      </text>
    );
  }

  const getAndPath = (x, y, w, h) =>
    `M ${x} ${y - h / 2} L ${x + w / 2} ${y - h / 2} A ${w / 2} ${
      h / 2
    } 0 0 1 ${x + w / 2} ${y + h / 2} L ${x} ${y + h / 2} Z`;
  const getOrPath = (x, y, w, h) =>
    `M ${x} ${y - h / 2} Q ${x + w * 0.6} ${y} ${x} ${y + h / 2} Q ${
      x + w * 0.8
    } ${y + h / 2} ${x + w} ${y} Q ${x + w * 0.8} ${y - h / 2} ${x} ${
      y - h / 2
    } Z`;
  const getOrIntersectX = (x, y, w, h, pinY) =>
    x + 1.2 * w * ((pinY - (y - h / 2)) / h) * (1 - (pinY - (y - h / 2)) / h);

  const drawLogic = (eqStr, targetX, targetY, targetNet) => {
    const primaryNet = Array.isArray(targetNet) ? targetNet[0] : targetNet;

    if (!eqStr || eqStr === "0" || eqStr === "1") {
      const val = eqStr || "0";
      labels.push(
        <text
          key={`${targetX}-${targetY}`}
          x={targetX - 35}
          y={targetY + 5}
          textAnchor="end"
          fontSize="16"
          fontWeight="bold"
          fill={getTextColor(targetNet)}
        >
          {val}
        </text>
      );
      addHWire(targetX - 30, targetX, targetY, targetNet);
      return;
    }

    const terms = eqStr.split("+").map((t) =>
      t
        .trim()
        .split("·")
        .map((v) => v.trim())
    );
    const termCount = terms.length;
    const andW = 40;
    const andH = 40;
    const orW = 35;
    const orH = 45;
    const orX = targetX - orW - 10;
    const andX = orX - andW - 50;
    const baseDropX = termCount === 1 ? targetX - andW - 40 : andX - 40;

    const routeVar = (vName, tx, ty, preferredDropX) => {
      const origin = varOrigins[vName];
      if (origin) {
        const minX = Math.min(origin.x, tx);
        const maxX = Math.max(origin.x, tx);
        let isClear = true;

        for (let i = 0; i < numVars; i++) {
          const ffX = startX + i * gapX;
          const blockMinX = ffX - 20;
          const blockMaxX = ffX + ffW + 20;
          const blockMinY = ffY - 20;
          const blockMaxY = ffY + ffH + 20;

          if (maxX > blockMinX && minX < blockMaxX) {
            if (ty > blockMinY && ty < blockMaxY) {
              isClear = false;
              break;
            }
          }
        }

        if (isClear) {
          addVWire(origin.x, origin.y, ty, vName);
          addHWire(origin.x, tx + 3, ty, vName);
          return;
        }
      }

      let by = topY[vName] !== undefined ? topY[vName] : bottomY[vName];
      if (by === undefined) return;
      const dropX = getFreeVTrack(preferredDropX);
      addHWire(dropX, tx + 3, ty, vName);
      addVWire(dropX, by, ty, vName);
      registerNet(vName, dropX);

      if (origin && by === bottomY[vName]) {
        addVWire(origin.x, origin.y, by, vName);
        registerNet(vName, origin.x);
      }
    };

    if (termCount === 1 && terms[0].length === 1) {
      routeVar(terms[0][0], targetX, targetY, baseDropX);
    } else if (termCount === 1) {
      const gateX = targetX - andW - 10;
      logicGates.push(
        <path
          key={`and-${gateX}-${targetY}`}
          d={getAndPath(gateX, targetY, andW, andH)}
          fill={theme.gateBg}
          stroke={theme.wire}
          strokeWidth={strokeW}
        />
      );
      addHWire(gateX + andW, targetX, targetY, targetNet);
      const pinSpread = Math.min(15, andH / terms[0].length);
      const startY = targetY - ((terms[0].length - 1) * pinSpread) / 2;
      terms[0].forEach((v, idx) =>
        routeVar(v, gateX, startY + idx * pinSpread, baseDropX)
      );
    } else {
      logicGates.push(
        <path
          key={`or-${orX}-${targetY}`}
          d={getOrPath(orX, targetY, orW, orH)}
          fill={theme.gateBg}
          stroke={theme.wire}
          strokeWidth={strokeW}
        />
      );
      addHWire(orX + orW, targetX, targetY, targetNet);

      const andSpacing = 55;
      const orPinSpread = Math.min(10, (orH * 0.7) / termCount);
      const orStartY = targetY - ((termCount - 1) * orPinSpread) / 2;
      const andStartY = targetY - ((termCount - 1) * andSpacing) / 2;

      terms.forEach((term, idx) => {
        const pinY = orStartY + idx * orPinSpread;
        const intersectX = getOrIntersectX(orX, targetY, orW, orH, pinY);

        if (term.length === 1) {
          routeVar(term[0], intersectX, pinY, baseDropX);
        } else {
          const andY = andStartY + idx * andSpacing;
          logicGates.push(
            <path
              key={`and-${andX}-${andY}`}
              d={getAndPath(andX, andY, andW, andH)}
              fill={theme.gateBg}
              stroke={theme.wire}
              strokeWidth={strokeW}
            />
          );
          const distFromCenter = Math.abs(idx - (termCount - 1) / 2);
          const joinX = andX + andW + 15 + distFromCenter * 8;
          const localNet = `${primaryNet}-term${idx}`;

          addHWire(andX + andW, joinX, andY, localNet);
          addVWire(joinX, andY, pinY, localNet);
          addHWire(joinX, intersectX + 3, pinY, localNet);

          const andPinSpread = Math.min(15, andH / term.length);
          const andInputStartY = andY - ((term.length - 1) * andPinSpread) / 2;
          term.forEach((v, jdx) =>
            routeVar(v, andX, andInputStartY + jdx * andPinSpread, baseDropX)
          );
        }
      });
    }
  };

  addHWire(65, lastFfX + ffW / 2, clkY, "CLK");
  labels.push(
    <text
      key="lbl-clk"
      x="25"
      y={clkY + 5}
      fontWeight="bold"
      fontSize="16"
      fill={getTextColor("CLK")}
    >
      CLK
    </text>
  );

  ffList.forEach((qIndex, idx) => {
    const xPos = startX + idx * gapX;
    const svName = getStateVarName(qIndex, numVars, stateVarConv);

    logicGates.push(
      <rect
        key={`ff-rect-${svName}`}
        x={xPos}
        y={ffY}
        width={ffW}
        height={ffH}
        fill={theme.gateBg}
        stroke={theme.wire}
        strokeWidth={strokeW}
        rx="4"
      />
    );
    labels.push(
      <text
        key={`ff-lbl-${svName}`}
        x={xPos + ffW / 2}
        y={ffY - 15}
        textAnchor="middle"
        fontSize="20"
        fontWeight="bold"
        fill={theme.text}
      >
        {svName}
      </text>
    );
    labels.push(
      <text
        key={`ff-type-${svName}`}
        x={xPos + ffW / 2}
        y={ffY + ffH / 2 + 6}
        textAnchor="middle"
        fontSize="18"
        fontWeight="bold"
        fill={isDarkMode ? "#666" : "#ccc"}
      >
        {ffType}
      </text>
    );

    logicGates.push(
      <path
        key={`clk-tri-${svName}`}
        d={`M ${xPos + ffW / 2 - 8} ${ffY + ffH} L ${xPos + ffW / 2} ${
          ffY + ffH - 10
        } L ${xPos + ffW / 2 + 8} ${ffY + ffH}`}
        fill="none"
        stroke={theme.wire}
        strokeWidth={strokeW}
      />
    );

    let clkInputY = ffY + ffH;
    if (clockEdge === "Falling") {
      logicGates.push(
        <circle
          key={`clk-bub-${svName}`}
          cx={xPos + ffW / 2}
          cy={ffY + ffH + 4}
          r="4"
          fill={theme.gateBg}
          stroke={theme.wire}
          strokeWidth={strokeW}
        />
      );
      clkInputY += 8;
    }
    const clkDropX = getFreeVTrack(xPos + ffW / 2);
    addHWire(xPos + ffW / 2, clkDropX, clkInputY, "CLK");
    addVWire(clkDropX, clkInputY, clkY, "CLK");

    const outQY = ffY + 30;
    labels.push(
      <text
        key={`pin-q-${svName}`}
        x={xPos + ffW - 20}
        y={outQY + 5}
        fontSize="16"
        fontWeight="bold"
        fill={getTextColor(svName)}
      >
        Q
      </text>
    );
    if (usedVars.has(svName)) {
      const tapX = tapTracks[svName];
      addHWire(xPos + ffW, tapX, outQY, svName);
    }

    const outQBarY = ffY + ffH - 30;
    labels.push(
      <text
        key={`pin-qbar-${svName}`}
        x={xPos + ffW - 25}
        y={outQBarY + 5}
        fontSize="16"
        fontWeight="bold"
        fill={getTextColor(`${svName}'`)}
      >
        Q'
      </text>
    );
    if (usedVars.has(`${svName}'`)) {
      const tapX = tapTracks[`${svName}'`];
      addHWire(xPos + ffW, tapX, outQBarY, `${svName}'`);
    }

    if (ffType === "JK" || ffType === "SR") {
      const pin1 = ffType === "JK" ? "J" : "S";
      const pin2 = ffType === "JK" ? "K" : "R";
      const net1 = getFfInputName(ffType, pin1, svName);
      const net2 = getFfInputName(ffType, pin2, svName);
      const eq1 = equationsData[net1]?.equation || "0";
      const eq2 = equationsData[net2]?.equation || "0";

      labels.push(
        <text
          key={`pin1-${svName}`}
          x={xPos + 10}
          y={outQY + 5}
          fontSize="16"
          fontWeight="bold"
          fill={getTextColor(net1)}
        >
          {net1}
        </text>
      );
      labels.push(
        <text
          key={`pin2-${svName}`}
          x={xPos + 10}
          y={outQBarY + 5}
          fontSize="16"
          fontWeight="bold"
          fill={getTextColor(net2)}
        >
          {net2}
        </text>
      );

      if (eq1 === eq2) {
        const midY = (outQY + outQBarY) / 2;
        const combinedNet = [net1, net2];
        drawLogic(eq1, xPos - 20, midY, combinedNet);
        const branchX = xPos - 10;
        addHWire(xPos - 20, branchX, midY, combinedNet);
        addVWire(branchX, outQY, midY, combinedNet);
        addVWire(branchX, midY, outQBarY, combinedNet);
        addHWire(branchX, xPos, outQY, net1);
        addHWire(branchX, xPos, outQBarY, net2);
      } else {
        drawLogic(eq1, xPos, outQY, net1);
        drawLogic(eq2, xPos, outQBarY, net2);
      }
    } else {
      const pinY = ffY + ffH / 2;
      const netD = getFfInputName(ffType, ffType, svName);
      labels.push(
        <text
          key={`pin-dt-${svName}`}
          x={xPos + 10}
          y={pinY + 5}
          fontSize="16"
          fontWeight="bold"
          fill={getTextColor(netD)}
        >
          {netD}
        </text>
      );
      drawLogic(equationsData[netD]?.equation, xPos, pinY, netD);
    }
  });

  const zEq = equationsData[outputName]?.equation || "0";
  const zX = lastFfX + ffW + 200;
  const zY = clkY + 60;

  logicGates.push(
    <line
      key="arr-z"
      x1={zX}
      y1={zY}
      x2={zX + 40}
      y2={zY}
      stroke={activeNet === outputName ? highlightColor : theme.wire}
      strokeWidth={activeNet === outputName ? strokeW + 2 : strokeW}
      markerEnd="url(#arrow)"
    />
  );
  labels.push(
    <text
      key="lbl-z"
      x={zX + 45}
      y={zY + 6}
      fontWeight="bold"
      fontSize="20"
      fill={getTextColor(outputName, isDarkMode ? "#ff4d4f" : "#f5222d")}
    >
      {outputName}
    </text>
  );
  drawLogic(zEq, zX, zY, outputName);

  Object.keys(netBounds).forEach((vName) => {
    const bounds = netBounds[vName];
    if (!bounds || bounds.length < 2) return;
    let minX = Math.min(...bounds);
    const maxX = Math.max(...bounds);
    const by = topY[vName] !== undefined ? topY[vName] : bottomY[vName];
    if (by !== undefined && minX !== maxX) {
      addHWire(minX, maxX, by, vName);
    }
  });

  const allNets = [inputName, `${inputName}'`, outputName];
  for (let i = 0; i < numVars; i++) {
    const svName = getStateVarName(i, numVars, stateVarConv);
    allNets.push(svName, `${svName}'`);
  }
  allNets.sort((a, b) => b.length - a.length);

  const renderEquationText = (targetNet, eqStr, x, y) => {
    const targetColor = activeNet === targetNet ? highlightColor : theme.text;
    const eqElements = [];

    eqElements.push(
      <tspan
        key="target"
        fill={targetColor}
        cursor="pointer"
        onMouseEnter={() => setHoveredNet(targetNet)}
        onMouseLeave={() => setHoveredNet(null)}
        onClick={(e) => {
          e.stopPropagation();
          setPinnedNet(pinnedNet === targetNet ? null : targetNet);
        }}
      >
        {targetNet}
      </tspan>
    );
    eqElements.push(
      <tspan key="eq" fill={theme.text}>
        {" "}
        ={" "}
      </tspan>
    );

    if (!eqStr || eqStr === "0" || eqStr === "1") {
      eqElements.push(
        <tspan key="val" fill={theme.text}>
          {eqStr || "0"}
        </tspan>
      );
    } else {
      let currentIdx = 0;
      let tKey = 0;
      while (currentIdx < eqStr.length) {
        let matchedNet = allNets.find((net) =>
          eqStr.startsWith(net, currentIdx)
        );
        if (matchedNet) {
          const isActive = activeNet === matchedNet;
          eqElements.push(
            <tspan
              key={`t-${tKey++}`}
              fill={isActive ? highlightColor : theme.text}
              cursor="pointer"
              fontWeight={isActive ? "bold" : "normal"}
              onMouseEnter={() => setHoveredNet(matchedNet)}
              onMouseLeave={() => setHoveredNet(null)}
              onClick={(e) => {
                e.stopPropagation();
                setPinnedNet(pinnedNet === matchedNet ? null : matchedNet);
              }}
            >
              {matchedNet}
            </tspan>
          );
          currentIdx += matchedNet.length;
        } else {
          eqElements.push(
            <tspan key={`t-${tKey++}`} fill={theme.textSecondary}>
              {eqStr[currentIdx]}
            </tspan>
          );
          currentIdx++;
        }
      }
    }
    return (
      <text
        key={`eqtxt-${targetNet}`}
        x={x}
        y={y}
        fontSize="18"
        fontFamily="monospace"
        fontWeight="bold"
      >
        {eqElements}
      </text>
    );
  };

  const eqListToDraw = [];
  for (let i = numVars - 1; i >= 0; i--) {
    const svName = getStateVarName(i, numVars, stateVarConv);
    if (ffType === "JK") {
      eqListToDraw.push(getFfInputName("JK", "J", svName));
      eqListToDraw.push(getFfInputName("JK", "K", svName));
    } else if (ffType === "SR") {
      eqListToDraw.push(getFfInputName("SR", "S", svName));
      eqListToDraw.push(getFfInputName("SR", "R", svName));
    } else {
      eqListToDraw.push(getFfInputName(ffType, ffType, svName));
    }
  }
  eqListToDraw.push(outputName);

  let currentEqY = clkY + 120;
  logicGates.push(
    <text
      key="eq-title"
      x="40"
      y={currentEqY}
      fontSize="18"
      fontWeight="bold"
      fill={theme.textSecondary}
      style={{ letterSpacing: "1px" }}
    >
      ▶ ALL EQUATIONS
    </text>
  );
  currentEqY += 35;

  eqListToDraw.forEach((net) => {
    const eqStr = equationsData[net]?.equation || "0";
    logicGates.push(renderEquationText(net, eqStr, 60, currentEqY));
    currentEqY += 28;
  });

  const finalEqY = currentEqY + 40;
  const canvasHeightWithEq = Math.max(canvasH, finalEqY);

  const renderWires = () => {
    const normalPaths = [];
    const highlightedPaths = [];
    const r = 5;
    const dynamicDots = [];
    const dotSet = new Set();
    const candidatePoints = [];

    vLines.forEach((v) => {
      candidatePoints.push({ x: v.x, y: v.y1 });
      candidatePoints.push({ x: v.x, y: v.y2 });
    });

    candidatePoints.forEach((pt) => {
      const { x: cx, y: cy } = pt;
      const key = `${cx},${cy}`;
      if (dotSet.has(key)) return;

      let up = false,
        down = false,
        left = false,
        right = false;

      vLines.forEach((v) => {
        if (v.x === cx) {
          const minY = Math.min(v.y1, v.y2);
          const maxY = Math.max(v.y1, v.y2);
          if (minY < cy && maxY >= cy) up = true;
          if (minY <= cy && maxY > cy) down = true;
        }
      });
      hLines.forEach((h) => {
        if (h.y === cy) {
          const minX = Math.min(h.x1, h.x2);
          const maxX = Math.max(h.x1, h.x2);
          if (minX < cx && maxX >= cx) left = true;
          if (minX <= cx && maxX > cx) right = true;
        }
      });

      if (
        (up ? 1 : 0) + (down ? 1 : 0) + (left ? 1 : 0) + (right ? 1 : 0) >=
        3
      ) {
        const matchingNet =
          vLines.find(
            (v) =>
              v.x === cx &&
              Math.min(v.y1, v.y2) <= cy &&
              Math.max(v.y1, v.y2) >= cy
          )?.net ||
          hLines.find(
            (h) =>
              Math.min(h.x1, h.x2) <= cx &&
              Math.max(h.x1, h.x2) >= cx &&
              h.y === cy
          )?.net;
        dynamicDots.push({ x: cx, y: cy, net: matchingNet });
        dotSet.add(key);
      }
    });

    const makeInteractive = (
      key,
      pathD,
      net,
      isLine = false,
      x1,
      y1,
      x2,
      y2
    ) => {
      const isActive = Array.isArray(net)
        ? net.includes(activeNet)
        : net && activeNet === net;
      const actionNet = Array.isArray(net) ? net[0] : net;
      const color = isActive ? highlightColor : theme.wire;
      const width = isActive ? strokeW + 2 : strokeW;

      const handlers = {
        onMouseEnter: () => actionNet && setHoveredNet(actionNet),
        onMouseLeave: () => actionNet && setHoveredNet(null),
        onClick: (e) => {
          if (!actionNet) return;
          e.stopPropagation();
          setPinnedNet(pinnedNet === actionNet ? null : actionNet);
        },
      };

      const element = (
        <g
          key={key}
          {...handlers}
          style={{ cursor: net ? "pointer" : "default" }}
        >
          {isLine ? (
            <>
              <line
                x1={x1}
                y1={y1}
                x2={x2}
                y2={y2}
                stroke={color}
                strokeWidth={width}
              />
              <line
                x1={x1}
                y1={y1}
                x2={x2}
                y2={y2}
                stroke="transparent"
                strokeWidth="15"
              />
            </>
          ) : (
            <>
              <path d={pathD} fill="none" stroke={color} strokeWidth={width} />
              <path
                d={pathD}
                fill="none"
                stroke="transparent"
                strokeWidth="15"
              />
            </>
          )}
        </g>
      );
      if (isActive) highlightedPaths.push(element);
      else normalPaths.push(element);
    };

    vLines.forEach((vl, i) =>
      makeInteractive(`v-${i}`, null, vl.net, true, vl.x, vl.y1, vl.x, vl.y2)
    );

    hLines.forEach((hl, i) => {
      let crossings = vLines
        .filter(
          (v) =>
            v.x > Math.min(hl.x1, hl.x2) + r &&
            v.x < Math.max(hl.x1, hl.x2) - r &&
            Math.min(v.y1, v.y2) < hl.y &&
            Math.max(v.y1, v.y2) > hl.y
        )
        .filter((v) => !dotSet.has(`${v.x},${hl.y}`))
        .map((v) => v.x)
        .sort((a, b) => a - b);
      if (crossings.length === 0) {
        makeInteractive(`h-${i}`, null, hl.net, true, hl.x1, hl.y, hl.x2, hl.y);
        return;
      }

      let d = `M ${Math.min(hl.x1, hl.x2)} ${hl.y}`;
      let currX = Math.min(hl.x1, hl.x2);
      crossings.forEach((cx) => {
        if (cx - r > currX) {
          d += ` L ${cx - r} ${hl.y} A ${r} ${r} 0 0 0 ${cx + r} ${hl.y}`;
          currX = cx + r;
        }
      });
      d += ` L ${Math.max(hl.x1, hl.x2)} ${hl.y}`;
      makeInteractive(`hj-${i}`, d, hl.net, false);
    });

    dynamicDots.forEach((dot, i) => {
      const isActive = Array.isArray(dot.net)
        ? dot.net.includes(activeNet)
        : dot.net && activeNet === dot.net;
      const element = (
        <circle
          key={`dot-${i}`}
          cx={dot.x}
          cy={dot.y}
          r={isActive ? strokeW + 4 : 4}
          fill={isActive ? highlightColor : theme.wire}
          style={{ pointerEvents: "none" }}
        />
      );
      if (isActive) highlightedPaths.push(element);
      else normalPaths.push(element);
    });

    return [...normalPaths, ...highlightedPaths];
  };

  const handleZoomIn = () => setScale((s) => Math.min(s + 0.2, 3));
  const handleZoomOut = () => setScale((s) => Math.max(s - 0.2, 0.5));
  const handleReset = () => setScale(1);

  const toggleFullscreen = () => {
    if (!document.fullscreenElement)
      containerRef.current
        ?.requestFullscreen()
        .catch((err) => console.error(err));
    else document.exitFullscreen();
  };

  const handleDownloadImg = () => {
    if (!svgRef.current) return;
    const svgElement = svgRef.current;
    const svgData = new XMLSerializer().serializeToString(svgElement);
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d");

    canvas.width = parseInt(
      svgElement.getAttribute("width") || svgElement.clientWidth
    );
    canvas.height = parseInt(
      svgElement.getAttribute("height") || svgElement.clientHeight
    );

    const img = new Image();
    const blob = new Blob([svgData], { type: "image/svg+xml;charset=utf-8" });
    const url = URL.createObjectURL(blob);

    img.onload = () => {
      ctx.fillStyle = theme.bg;
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0);
      URL.revokeObjectURL(url);
      const pngUrl = canvas.toDataURL("image/png");
      const link = document.createElement("a");
      link.href = pngUrl;
      link.download = "sequential_circuit.png";
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
    };
    img.src = url;
  };

  const btnStyle = {
    padding: "4px 10px",
    background: theme.panelBg,
    border: `1px solid ${theme.border}`,
    borderRadius: "4px",
    cursor: "pointer",
    fontSize: "14px",
    fontWeight: "bold",
    color: theme.text,
  };

  return (
    <div
      ref={containerRef}
      style={{
        display: "flex",
        flexDirection: "column",
        height: isReportMode ? "auto" : "100%",
        width: "100%",
        background: theme.bg,
      }}
    >
      {!isReportMode && (
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            padding: "10px",
            borderBottom: `1px solid ${theme.border}`,
            background: theme.panelBg,
          }}
        >
          <div style={{ display: "flex", gap: "5px", alignItems: "center" }}>
            <button onClick={handleZoomIn} style={btnStyle}>
              🔍 +
            </button>
            <button onClick={handleZoomOut} style={btnStyle}>
              🔍 -
            </button>
            <button onClick={handleReset} style={btnStyle}>
              🔄 Reset
            </button>

            <div
              style={{
                display: "flex",
                alignItems: "center",
                border: `1px solid ${theme.border}`,
                borderRadius: "4px",
                padding: "2px 8px",
                background: theme.panelBg,
                marginLeft: "10px",
                marginRight: "5px",
              }}
            >
              <label
                htmlFor="highlight-color"
                style={{
                  fontSize: "14px",
                  fontWeight: "bold",
                  color: theme.text,
                  marginRight: "8px",
                  cursor: "pointer",
                }}
              >
                🎨 Tracking colors
              </label>
              <input
                id="highlight-color"
                type="color"
                value={highlightColor}
                onChange={(e) => setHighlightColor(e.target.value)}
                style={{
                  border: "none",
                  padding: 0,
                  width: "24px",
                  height: "24px",
                  cursor: "pointer",
                  background: "transparent",
                }}
              />
            </div>

            <button onClick={toggleFullscreen} style={btnStyle}>
              ⤢ Fullscreen
            </button>
          </div>
          <button
            onClick={handleDownloadImg}
            style={{
              ...btnStyle,
              background: "#52c41a",
              color: "white",
              borderColor: "#52c41a",
            }}
          >
            📥 Download PNG
          </button>
        </div>
      )}

      <div
        style={{
          flexGrow: 1,
          overflow: isReportMode ? "visible" : "auto",
          background: theme.bg,
          display: "flex",
          justifyContent: "flex-start",
          alignItems: "flex-start",
          padding: "20px",
        }}
      >
        <div
          style={{
            transform: `scale(${scale})`,
            transformOrigin: "top left",
            transition: "transform 0.2s ease",
          }}
        >
          <svg
            onClick={() => setPinnedNet(null)}
            ref={svgRef}
            width={canvasW}
            height={canvasHeightWithEq}
            style={{
              background: theme.bg,
              border: `1px solid ${theme.border}`,
            }}
          >
            <defs>
              <marker
                id="arrow"
                viewBox="0 0 10 10"
                refX="9"
                refY="5"
                markerWidth="5"
                markerHeight="5"
                orient="auto-start-reverse"
              >
                <path
                  d="M 0 0 L 10 5 L 0 10 z"
                  fill={activeNet === outputName ? highlightColor : theme.wire}
                />
              </marker>
              <pattern
                id="grid"
                width="20"
                height="20"
                patternUnits="userSpaceOnUse"
              >
                <path
                  d={`M 20 0 L 0 0 0 20`}
                  fill="none"
                  stroke={theme.grid}
                  strokeWidth="1"
                />
              </pattern>
            </defs>

            {showGrid && !isReportMode && (
              <rect width="100%" height="100%" fill="url(#grid)" />
            )}

            {renderWires()}
            {logicGates}
            {labels}
          </svg>
        </div>
      </div>
    </div>
  );
}
