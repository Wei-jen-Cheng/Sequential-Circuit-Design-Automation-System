import React from "react";

// =====================================================================
// [卡諾圖繪製引擎] 負責將 Minterms 畫成 2D 的格雷碼表格
// =====================================================================
export default function KMapRenderer({
  targetName,
  numVars,
  ones,
  dcs,
  equation,
}) {
  // 卡諾圖通常只畫到 4 個變數。超過的話在 2D 平面太難呈現，我們給予防呆提示。
  if (numVars > 4) {
    return (
      <div style={{ color: "#999" }}>
        變數超過 4 個，暫不支援 K-map 視覺化。
      </div>
    );
  }

  // 1. 決定行列的變數分配與格雷碼順序 (嚴格遵守 X 在最高位的邏輯)
  let colVars = "";
  let rowVars = "";
  let colCodes = [];
  let rowCodes = [];

  if (numVars === 2) {
    // 2 變數: X Q0
    colVars = "X";
    rowVars = "Q0";
    colCodes = ["0", "1"];
    rowCodes = ["0", "1"];
  } else if (numVars === 3) {
    // 3 變數: X Q1 Q0 (符合你照片中的結構)
    colVars = "X";
    rowVars = "Q1 Q0";
    colCodes = ["0", "1"];
    rowCodes = ["00", "01", "11", "10"]; // 格雷碼排列
  } else if (numVars === 4) {
    // 4 變數: X Q2 Q1 Q0
    colVars = "X Q2";
    rowVars = "Q1 Q0";
    colCodes = ["00", "01", "11", "10"];
    rowCodes = ["00", "01", "11", "10"];
  }

  // 2. 輔助函式：根據座標找出這格應該填什麼
  const getCellValue = (colCode, rowCode) => {
    // 把直行(X)與橫列(Q)的二進位字串接起來，就是真實的 Minterm
    const minterm = parseInt(colCode + rowCode, 2);
    if (ones.includes(minterm)) return "1";
    if (dcs.includes(minterm)) return "X";
    return "0";
  };

  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        width: "100%",
      }}
    >
      <h4 style={{ margin: "0 0 20px 0", color: "#333" }}>
        K-Map ({targetName})
      </h4>

      <table
        style={{
          borderCollapse: "collapse",
          textAlign: "center",
          position: "relative",
        }}
      >
        <tbody>
          {/* --- 第一列：右上角的變數標籤 (例如 X) --- */}
          <tr>
            <td style={{ border: "none" }}></td>
            <td
              colSpan={colCodes.length}
              style={{
                border: "none",
                paddingBottom: "10px",
                fontWeight: "bold",
                color: "#555",
              }}
            >
              {colVars}
            </td>
          </tr>

          {/* --- 第二列：Col 的格雷碼 --- */}
          <tr>
            <td
              style={{
                border: "none",
                paddingRight: "15px",
                fontWeight: "bold",
                color: "#555",
                verticalAlign: "bottom",
              }}
            >
              {rowVars}
            </td>
            {colCodes.map((code) => (
              <td
                key={code}
                style={{
                  padding: "5px 15px",
                  fontWeight: "bold",
                  border: "none",
                }}
              >
                {code}
              </td>
            ))}
          </tr>

          {/* --- 資料列：Row 的格雷碼 與 K-map 的方格 --- */}
          {rowCodes.map((rowCode) => (
            <tr key={rowCode}>
              {/* 左側的列標籤 */}
              <td
                style={{
                  padding: "10px 15px",
                  fontWeight: "bold",
                  border: "none",
                }}
              >
                {rowCode}
              </td>

              {/* 繪製每一格資料 */}
              {colCodes.map((colCode) => {
                const val = getCellValue(colCode, rowCode);
                const isOne = val === "1";
                const isX = val === "X";

                return (
                  <td
                    key={colCode}
                    style={{
                      width: "60px",
                      height: "60px",
                      border: "1px solid #666",
                      fontSize: "22px",
                      // 如果是 1 就用藍色凸顯，X 用淡灰色，0 用灰色
                      color: isOne ? "#1890ff" : isX ? "#aaa" : "#ccc",
                      fontWeight: isOne ? "bold" : "normal",
                      backgroundColor: isOne ? "#e6f7ff" : "transparent",
                      transition: "all 0.3s",
                    }}
                  >
                    {val}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>

      {/* 底部顯示化簡結果 */}
      <div
        style={{
          marginTop: "25px",
          fontSize: "16px",
          fontWeight: "bold",
          color: "#1890ff",
          fontFamily: "monospace",
        }}
      >
        (Simplified) {targetName} = {equation}
      </div>
    </div>
  );
}
