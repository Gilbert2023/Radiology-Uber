//+------------------------------------------------------------------+
//| GoldTrendEA.mq5  v2                                              |
//| Price-action Expert Advisor for XAUUSD (MT5 / Exness)            |
//|                                                                  |
//| Entry = trend filter + break & retest of a swing level,          |
//| scored by extra confluence:                                      |
//|   - Fibonacci retracement of the breakout leg (golden zone)      |
//|   - Touch of a rising/falling trendline (last two swing points)  |
//|   - Rejection candle on the retest bar                           |
//| Risk: % of balance per trade (compounds automatically), daily    |
//| loss stop, max trades/day, spread + session filters,             |
//| break-even and ATR trailing stop.                                |
//|                                                                  |
//| Small USD accounts ($10-$50): min lot 0.01 = $1 per $1 gold move.|
//| "Small account" settings allow the min lot and tighten the stop  |
//| so one loss stays within InpHardMaxRiskPct of the balance.       |
//|                                                                  |
//| TEST ON A DEMO ACCOUNT FIRST. No strategy guarantees profit.     |
//+------------------------------------------------------------------+
#property copyright "Starter template - use at your own risk"
#property version   "2.10"

#include <Trade\Trade.mqh>

input group "Trend filter"
input ENUM_TIMEFRAMES InpTF       = PERIOD_M15; // Signal timeframe
input int    InpTrendEMA          = 200;
input int    InpMidEMA            = 50;

input group "Break & retest"
input int    InpSwingStrength     = 3;     // Bars on each side to confirm a swing point
input int    InpLookback          = 150;   // Bars scanned for structure
input int    InpRetestWindow      = 12;    // Max bars between breakout and retest
input double InpRetestTolATR      = 0.25;  // How close to the level counts as a retest (x ATR)

input group "Confluence (extra confirmations)"
input bool   InpUseFib            = true;
input double InpFibMin            = 0.382; // Retracement zone start
input double InpFibMax            = 0.618; // Retracement zone end
input bool   InpUseTrendline      = true;
input double InpTLTolATR          = 0.3;   // Trendline touch tolerance (x ATR)
input bool   InpUseRejection      = true;  // Retest bar closes strongly away from level
input int    InpMinScore          = 1;     // Extra confirmations required (0-3)

input group "Exits"
input int    InpATRPeriod         = 14;
input double InpSLBufferATR       = 0.3;   // SL beyond the retest candle (x ATR)
input double InpMinSL_ATR         = 0.5;
input double InpMaxSL_ATR         = 3.0;   // Skip trade if stop would be wider
input double InpRR                = 2.0;   // Take profit = stop distance x this
input bool   InpUseBreakEven      = true;  // Move SL to entry at +1R
input bool   InpUseTrail          = true;  // ATR trailing stop after break-even
input double InpTrail_ATR         = 1.0;

input group "Risk & money"
input double InpRiskPct           = 1.0;   // % of balance per trade (compounds as balance grows)
input bool   InpAllowMinLot       = true;  // Small account: if lot < broker minimum, use minimum...
input double InpHardMaxRiskPct    = 10.0;  // ...but never risk more than this % on one trade
input bool   InpFitStopToRisk     = true;  // Small account: tighten stop so min lot fits the hard max
input double InpFitMinSL_ATR      = 0.3;   // Tightest stop allowed when fitting (x ATR)
input double InpMaxDailyLossPct   = 15.0;  // No new trades today after closed losses reach this %
input int    InpMaxTradesPerDay   = 4;
input int    InpMaxSpreadPts      = 350;   // Skip entries if spread is wider (points)

input group "Session (broker server time)"
input int    InpStartHour         = 8;
input int    InpEndHour           = 20;
input bool   InpNoFridayLate      = true;  // No new trades after Friday 16:00

input group "Misc"
input long   InpMagic             = 20261204;
input bool   InpDrawSetups        = true;  // Draw level, fib and trendline on the chart

#define OBJ_PREFIX "GTEA_"

CTrade   trade;
int      hTrend = INVALID_HANDLE, hMid = INVALID_HANDLE, hATR = INVALID_HANDLE;
datetime lastBarTime = 0;

// Price series for the current side. For sells the series is mirrored
// (prices negated, highs/lows swapped) so one set of "long" rules
// handles both directions.
double gO[], gH[], gL[], gC[], gTrend[], gMid[];
int    gN = 0;

struct Setup
{
   bool   ok;
   int    score;
   double level;   int levelIdx;
   double legLow;  int legLowIdx;
   double legHigh; int legHighIdx;
   double slT;                // stop loss in mirrored space
   int    tl1, tl2;           // trendline swing indexes (-1 = none)
   double tl1P, tl2P;
};

//+------------------------------------------------------------------+
int OnInit()
{
   if(InpMidEMA >= InpTrendEMA)
   { Print("Mid EMA must be shorter than trend EMA"); return INIT_PARAMETERS_INCORRECT; }
   if(InpRiskPct <= 0 || InpRiskPct > 10)
   { Print("Risk per trade must be between 0 and 10%"); return INIT_PARAMETERS_INCORRECT; }
   if(InpSwingStrength < 1 || InpLookback < 50)
   { Print("Swing strength >= 1 and lookback >= 50 required"); return INIT_PARAMETERS_INCORRECT; }
   if(InpRiskPct > 3)
      PrintFormat("WARNING: %.1f%% risk per trade is aggressive. A losing streak can wipe the account.", InpRiskPct);

   hTrend = iMA(_Symbol, InpTF, InpTrendEMA, 0, MODE_EMA, PRICE_CLOSE);
   hMid   = iMA(_Symbol, InpTF, InpMidEMA,   0, MODE_EMA, PRICE_CLOSE);
   hATR   = iATR(_Symbol, InpTF, InpATRPeriod);
   if(hTrend == INVALID_HANDLE || hMid == INVALID_HANDLE || hATR == INVALID_HANDLE)
   { Print("Failed to create indicator handles"); return INIT_FAILED; }

   trade.SetExpertMagicNumber(InpMagic);
   trade.SetDeviationInPoints(50);
   trade.SetTypeFillingBySymbol(_Symbol);
   return INIT_SUCCEEDED;
}

void OnDeinit(const int reason)
{
   IndicatorRelease(hTrend);
   IndicatorRelease(hMid);
   IndicatorRelease(hATR);
}

//+------------------------------------------------------------------+
//| Generic helpers                                                  |
//+------------------------------------------------------------------+
bool GetBuf(int handle, double &out[], int count)
{
   ArraySetAsSeries(out, true);
   return CopyBuffer(handle, 0, 0, count, out) == count;
}

bool IsMine()
{
   return PositionGetInteger(POSITION_MAGIC) == InpMagic &&
          PositionGetString(POSITION_SYMBOL) == _Symbol;
}

datetime DayStart()
{
   MqlDateTime t;
   TimeToStruct(TimeCurrent(), t);
   t.hour = 0; t.min = 0; t.sec = 0;
   return StructToTime(t);
}

int CountOpen()
{
   int n = 0;
   for(int i = PositionsTotal() - 1; i >= 0; i--)
      if(PositionGetTicket(i) > 0 && IsMine()) n++;
   return n;
}

void TodayStats(double &closedPnL, int &entries)
{
   closedPnL = 0; entries = 0;
   if(!HistorySelect(DayStart(), TimeCurrent() + 60)) return;
   for(int i = HistoryDealsTotal() - 1; i >= 0; i--)
   {
      ulong d = HistoryDealGetTicket(i);
      if(d == 0) continue;
      if(HistoryDealGetInteger(d, DEAL_MAGIC) != InpMagic) continue;
      if(HistoryDealGetString(d, DEAL_SYMBOL) != _Symbol) continue;
      if(HistoryDealGetInteger(d, DEAL_ENTRY) == DEAL_ENTRY_IN) entries++;
      closedPnL += HistoryDealGetDouble(d, DEAL_PROFIT)
                 + HistoryDealGetDouble(d, DEAL_SWAP)
                 + HistoryDealGetDouble(d, DEAL_COMMISSION);
   }
}

// Blocks new entries once today's closed losses reach the limit.
// Open trades are left to their own stop loss.
bool DailyLossHit()
{
   double closed; int entries;
   TodayStats(closed, entries);
   double startBal = AccountInfoDouble(ACCOUNT_BALANCE) - closed;
   if(startBal <= 0) return true;
   return closed <= -startBal * InpMaxDailyLossPct / 100.0;
}

bool InSession()
{
   MqlDateTime t;
   TimeToStruct(TimeCurrent(), t);
   if(t.day_of_week == 0 || t.day_of_week == 6) return false;
   if(InpNoFridayLate && t.day_of_week == 5 && t.hour >= 16) return false;
   return t.hour >= InpStartHour && t.hour < InpEndHour;
}

//+------------------------------------------------------------------+
//| Price series (mirrored for sells)                                |
//+------------------------------------------------------------------+
bool LoadSeries(bool isBuy)
{
   MqlRates r[];
   ArraySetAsSeries(r, true);
   int n = CopyRates(_Symbol, InpTF, 0, InpLookback, r);
   if(n < InpLookback) return false;

   double t[], m[];
   if(!GetBuf(hTrend, t, n) || !GetBuf(hMid, m, n)) return false;

   ArrayResize(gO, n); ArrayResize(gH, n); ArrayResize(gL, n);
   ArrayResize(gC, n); ArrayResize(gTrend, n); ArrayResize(gMid, n);

   double s = isBuy ? 1.0 : -1.0;
   for(int i = 0; i < n; i++)          // index 0 = forming bar, 1 = last closed
   {
      gO[i]     = s * r[i].open;
      gC[i]     = s * r[i].close;
      gH[i]     = isBuy ? r[i].high : -r[i].low;
      gL[i]     = isBuy ? r[i].low  : -r[i].high;
      gTrend[i] = s * t[i];
      gMid[i]   = s * m[i];
   }
   gN = n;
   return true;
}

bool IsSwingHigh(int i)
{
   int k = InpSwingStrength;
   if(i - k < 1 || i + k >= gN) return false;
   for(int j = 1; j <= k; j++)
      if(gH[i] <= gH[i - j] || gH[i] < gH[i + j]) return false;
   return true;
}

bool IsSwingLow(int i)
{
   int k = InpSwingStrength;
   if(i - k < 1 || i + k >= gN) return false;
   for(int j = 1; j <= k; j++)
      if(gL[i] >= gL[i - j] || gL[i] > gL[i + j]) return false;
   return true;
}

//+------------------------------------------------------------------+
//| Setup detection ("long" rules on the loaded series)              |
//+------------------------------------------------------------------+
Setup FindSetup(double atr)
{
   Setup st;
   st.ok = false; st.score = 0; st.tl1 = -1; st.tl2 = -1;
   st.level = 0; st.levelIdx = 0; st.legLow = 0; st.legLowIdx = 0;
   st.legHigh = 0; st.legHighIdx = 0; st.slT = 0; st.tl1P = 0; st.tl2P = 0;

   // 1. Trend filter: price and mid EMA on the right side of the trend EMA
   if(!(gC[1] > gTrend[1] && gMid[1] > gTrend[1])) return st;

   double tol = atr * InpRetestTolATR;

   // 2. Break & retest of one of the 3 most recent swing highs
   int checked = 0;
   for(int h = InpSwingStrength + 2; h < gN - InpSwingStrength && checked < 3; h++)
   {
      if(!IsSwingHigh(h)) continue;
      checked++;
      double lvl = gH[h];

      // first close above the level after the swing formed
      int b = -1;
      for(int j = h - 1; j >= 2; j--)
         if(gC[j] > lvl) { b = j; break; }
      if(b < 0 || b - 1 > InpRetestWindow) continue;

      // level must have held since the break
      bool held = true;
      for(int j = b - 1; j >= 2; j--)
         if(gC[j] < lvl - tol) { held = false; break; }
      if(!held) continue;

      // last closed bar retests the level and closes above it
      if(!(gL[1] <= lvl + tol && gL[1] >= lvl - 2 * tol && gC[1] > lvl)) continue;

      // breakout must have had a real impulse
      int hiIdx = ArrayMaximum(gH, 1, b);
      if(hiIdx < 0 || gH[hiIdx] < lvl + atr * 0.5) continue;

      // origin of the breakout leg: most recent swing low before the break
      int lo = -1;
      for(int k = b + 1; k < gN - InpSwingStrength; k++)
         if(IsSwingLow(k)) { lo = k; break; }
      if(lo < 0 || gL[lo] >= lvl) continue;

      st.ok = true;
      st.level = lvl;          st.levelIdx = h;
      st.legHigh = gH[hiIdx];  st.legHighIdx = hiIdx;
      st.legLow = gL[lo];      st.legLowIdx = lo;
      break;
   }
   if(!st.ok) return st;

   // 3. Confluence score
   // 3a. Fibonacci retracement of the breakout leg
   double range = st.legHigh - st.legLow;
   if(InpUseFib && range > 0)
   {
      double retr = (st.legHigh - gL[1]) / range;
      if(retr >= InpFibMin && retr <= InpFibMax) st.score++;
   }

   // 3b. Rising trendline through the last two swing lows
   if(InpUseTrendline)
   {
      int s1 = -1, s2 = -1;
      for(int k = 2; k < gN - InpSwingStrength; k++)
         if(IsSwingLow(k)) { if(s1 < 0) s1 = k; else { s2 = k; break; } }
      if(s1 > 0 && s2 > 0 && gL[s1] > gL[s2])
      {
         st.tl1 = s1; st.tl1P = gL[s1];
         st.tl2 = s2; st.tl2P = gL[s2];
         double slope = (gL[s1] - gL[s2]) / (double)(s2 - s1);
         double tl    = gL[s1] + slope * (s1 - 1);
         if(MathAbs(gL[1] - tl) <= atr * InpTLTolATR && gC[1] > tl) st.score++;
      }
   }

   // 3c. Rejection candle: bullish close in the upper half of its range
   if(InpUseRejection)
   {
      double rng = gH[1] - gL[1];
      if(rng > 0 && gC[1] > gO[1] && gC[1] >= gL[1] + 0.5 * rng) st.score++;
   }

   // 4. Stop loss beyond the retest candle
   st.slT = gL[1] - atr * InpSLBufferATR;
   return st;
}

//+------------------------------------------------------------------+
//| Drawing                                                          |
//+------------------------------------------------------------------+
void DrawSetup(bool isBuy, const Setup &st)
{
   if(!InpDrawSetups) return;
   ObjectsDeleteAll(0, OBJ_PREFIX);
   double s = isBuy ? 1.0 : -1.0;
   datetime now = iTime(_Symbol, InpTF, 0);
   color col = isBuy ? clrDodgerBlue : clrTomato;

   string n1 = OBJ_PREFIX + "level";
   ObjectCreate(0, n1, OBJ_TREND, 0, iTime(_Symbol, InpTF, st.levelIdx), s * st.level, now, s * st.level);
   ObjectSetInteger(0, n1, OBJPROP_COLOR, col);
   ObjectSetInteger(0, n1, OBJPROP_WIDTH, 2);

   string n2 = OBJ_PREFIX + "fib";
   ObjectCreate(0, n2, OBJ_FIBO, 0,
                iTime(_Symbol, InpTF, st.legLowIdx),  s * st.legLow,
                iTime(_Symbol, InpTF, st.legHighIdx), s * st.legHigh);
   ObjectSetInteger(0, n2, OBJPROP_COLOR, clrGold);

   if(st.tl1 > 0 && st.tl2 > 0)
   {
      string n3 = OBJ_PREFIX + "trendline";
      ObjectCreate(0, n3, OBJ_TREND, 0,
                   iTime(_Symbol, InpTF, st.tl2), s * st.tl2P,
                   iTime(_Symbol, InpTF, st.tl1), s * st.tl1P);
      ObjectSetInteger(0, n3, OBJPROP_RAY_RIGHT, true);
      ObjectSetInteger(0, n3, OBJPROP_COLOR, clrLimeGreen);
   }
   ChartRedraw();
}

//+------------------------------------------------------------------+
//| Position sizing & orders                                         |
//+------------------------------------------------------------------+
// Account-currency loss for 1 lot moving 1.0 in price
double MoneyPerUnitPerLot()
{
   double tickVal  = SymbolInfoDouble(_Symbol, SYMBOL_TRADE_TICK_VALUE_LOSS);
   if(tickVal <= 0) tickVal = SymbolInfoDouble(_Symbol, SYMBOL_TRADE_TICK_VALUE);
   double tickSize = SymbolInfoDouble(_Symbol, SYMBOL_TRADE_TICK_SIZE);
   if(tickVal <= 0 || tickSize <= 0) return 0;
   return tickVal / tickSize;
}

double LotSize(double slDist, bool isBuy, double price)
{
   double perUnit = MoneyPerUnitPerLot();
   if(perUnit <= 0 || slDist <= 0) return 0;

   double bal        = AccountInfoDouble(ACCOUNT_BALANCE);
   double lossPerLot = slDist * perUnit;
   double lots       = bal * InpRiskPct / 100.0 / lossPerLot;

   double step = SymbolInfoDouble(_Symbol, SYMBOL_VOLUME_STEP);
   double minL = SymbolInfoDouble(_Symbol, SYMBOL_VOLUME_MIN);
   double maxL = SymbolInfoDouble(_Symbol, SYMBOL_VOLUME_MAX);
   lots = MathFloor(lots / step) * step;

   if(lots < minL)
   {
      double minRiskPct = minL * lossPerLot / bal * 100.0;
      if(InpAllowMinLot && minRiskPct <= InpHardMaxRiskPct)
         lots = minL;
      else
      {
         PrintFormat("Skipped: min lot would risk %.1f%% of balance (limit %.1f%%). Balance too small for this stop.",
                     minRiskPct, InpAllowMinLot ? InpHardMaxRiskPct : InpRiskPct);
         return 0;
      }
   }
   lots = MathMin(lots, maxL);
   int volDigits = (int)MathMax(0, MathCeil(-MathLog10(step)));
   lots = NormalizeDouble(lots, volDigits);

   double margin = 0;
   ENUM_ORDER_TYPE type = isBuy ? ORDER_TYPE_BUY : ORDER_TYPE_SELL;
   if(!OrderCalcMargin(type, _Symbol, lots, price, margin) ||
      margin > AccountInfoDouble(ACCOUNT_MARGIN_FREE))
   {
      Print("Skipped: not enough free margin");
      return 0;
   }
   return lots;
}

void OpenTrade(bool isBuy, double sl, double atr, int score)
{
   double price = isBuy ? SymbolInfoDouble(_Symbol, SYMBOL_ASK)
                        : SymbolInfoDouble(_Symbol, SYMBOL_BID);
   double minStop = (SymbolInfoInteger(_Symbol, SYMBOL_TRADE_STOPS_LEVEL)
                   + SymbolInfoInteger(_Symbol, SYMBOL_SPREAD)) * _Point;

   double slDist = isBuy ? price - sl : sl - price;
   slDist = MathMax(slDist, MathMax(atr * InpMinSL_ATR, minStop));
   if(slDist > atr * InpMaxSL_ATR)
   {
      Print("Skipped: stop would be wider than max ATR multiple");
      return;
   }

   // Small account: shrink the stop so the minimum lot stays within the hard max risk
   if(InpFitStopToRisk && InpAllowMinLot)
   {
      double perUnit = MoneyPerUnitPerLot();
      double minL    = SymbolInfoDouble(_Symbol, SYMBOL_VOLUME_MIN);
      double bal     = AccountInfoDouble(ACCOUNT_BALANCE);
      if(perUnit > 0 && minL > 0)
      {
         double maxDist   = bal * InpHardMaxRiskPct / 100.0 / (minL * perUnit);
         double floorDist = MathMax(atr * InpFitMinSL_ATR, minStop);
         if(slDist > maxDist)
         {
            if(maxDist < floorDist)
            {
               PrintFormat("Skipped: balance %.2f too small. Tightest safe stop %.2f would risk %.1f%% at min lot.",
                           bal, floorDist, floorDist * minL * perUnit / bal * 100.0);
               return;
            }
            slDist = maxDist * 0.995;  // stay just under the cap
         }
      }
   }

   sl        = NormalizeDouble(isBuy ? price - slDist : price + slDist, _Digits);
   double tp = NormalizeDouble(isBuy ? price + slDist * InpRR : price - slDist * InpRR, _Digits);

   double lots = LotSize(slDist, isBuy, price);
   if(lots <= 0) return;

   string cmt = StringFormat("GTEA B&R score %d", score);
   bool ok = isBuy ? trade.Buy(lots, _Symbol, price, sl, tp, cmt)
                   : trade.Sell(lots, _Symbol, price, sl, tp, cmt);
   if(ok)
      PrintFormat("%s %.2f lots @ %.2f SL %.2f TP %.2f (confluence %d)",
                  isBuy ? "BUY" : "SELL", lots, price, sl, tp, score);
   else
      PrintFormat("Order failed: %u %s", trade.ResultRetcode(), trade.ResultRetcodeDescription());
}

void ManagePositions(double atr)
{
   double stopsLvl = SymbolInfoInteger(_Symbol, SYMBOL_TRADE_STOPS_LEVEL) * _Point;
   double minMove  = atr * 0.1;
   double bid = SymbolInfoDouble(_Symbol, SYMBOL_BID);
   double ask = SymbolInfoDouble(_Symbol, SYMBOL_ASK);

   for(int i = PositionsTotal() - 1; i >= 0; i--)
   {
      ulong tk = PositionGetTicket(i);
      if(tk == 0 || !IsMine()) continue;

      long   type = PositionGetInteger(POSITION_TYPE);
      double open = PositionGetDouble(POSITION_PRICE_OPEN);
      double sl   = PositionGetDouble(POSITION_SL);
      double tp   = PositionGetDouble(POSITION_TP);
      if(sl <= 0) continue;
      double newSL = sl;

      if(type == POSITION_TYPE_BUY)
      {
         double R = open - sl;
         if(InpUseBreakEven && R > 0 && bid - open >= R) newSL = open;
         if(InpUseTrail && newSL >= open)
            newSL = MathMax(newSL, bid - atr * InpTrail_ATR);
         newSL = NormalizeDouble(newSL, _Digits);
         if(newSL - sl >= minMove && bid - newSL > stopsLvl)
            trade.PositionModify(tk, newSL, tp);
      }
      else
      {
         double R = sl - open;
         if(InpUseBreakEven && R > 0 && open - ask >= R) newSL = open;
         if(InpUseTrail && newSL <= open)
            newSL = MathMin(newSL, ask + atr * InpTrail_ATR);
         newSL = NormalizeDouble(newSL, _Digits);
         if(sl - newSL >= minMove && newSL - ask > stopsLvl)
            trade.PositionModify(tk, newSL, tp);
      }
   }
}

//+------------------------------------------------------------------+
void OnTick()
{
   if(DailyLossHit()) return;

   double atrBuf[];
   if(!GetBuf(hATR, atrBuf, 2)) return;
   double atr = atrBuf[1];
   if(atr <= 0) return;

   ManagePositions(atr);

   // Entries are checked once per closed bar
   datetime bt = iTime(_Symbol, InpTF, 0);
   if(bt == 0 || bt == lastBarTime) return;
   lastBarTime = bt;

   if(CountOpen() > 0 || !InSession()) return;

   double closed; int entries;
   TodayStats(closed, entries);
   if(entries >= InpMaxTradesPerDay) return;
   if(SymbolInfoInteger(_Symbol, SYMBOL_SPREAD) > InpMaxSpreadPts) return;

   for(int d = 0; d < 2; d++)
   {
      bool isBuy = (d == 0);
      if(!LoadSeries(isBuy)) return;
      Setup st = FindSetup(atr);
      if(!st.ok || st.score < InpMinScore) continue;

      DrawSetup(isBuy, st);
      OpenTrade(isBuy, isBuy ? st.slT : -st.slT, atr, st.score);
      break;
   }
}
//+------------------------------------------------------------------+
