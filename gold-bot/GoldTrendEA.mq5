//+------------------------------------------------------------------+
//| GoldTrendEA.mq5                                                  |
//| Starter trend-following Expert Advisor for XAUUSD (MT5 / Exness) |
//|                                                                  |
//| Strategy: EMA20 crosses EMA50 in the direction of the EMA200     |
//| trend, on closed bars only. Stop = ATR x 1.5, target = 2R.       |
//| Risk controls: % risk per trade, max daily loss, max trades/day, |
//| spread filter, session filter, break-even + ATR trailing stop.   |
//|                                                                  |
//| TEST ON A DEMO ACCOUNT FIRST. No strategy guarantees profit.     |
//+------------------------------------------------------------------+
#property copyright "Starter template - use at your own risk"
#property version   "1.00"

#include <Trade\Trade.mqh>

input group "Strategy"
input ENUM_TIMEFRAMES InpTF       = PERIOD_H1; // Signal timeframe
input int    InpFastEMA           = 20;
input int    InpSlowEMA           = 50;
input int    InpTrendEMA          = 200;
input int    InpATRPeriod         = 14;
input double InpSL_ATR            = 1.5;   // Stop loss = ATR x this
input double InpRR                = 2.0;   // Take profit = stop distance x this

input group "Risk"
input double InpRiskPct           = 0.5;   // % of balance risked per trade
input double InpMaxDailyLossPct   = 2.0;   // Close all + stop for the day at this loss
input int    InpMaxTradesPerDay   = 3;
input int    InpMaxSpreadPts      = 350;   // Skip entries if spread is wider (points)

input group "Trade management"
input bool   InpUseBreakEven      = true;  // Move SL to entry at +1R
input bool   InpUseTrail          = true;  // ATR trailing stop after break-even
input double InpTrail_ATR         = 1.0;

input group "Session (broker server time)"
input int    InpStartHour         = 8;
input int    InpEndHour           = 20;
input bool   InpNoFridayLate      = true;  // No new trades after Friday 16:00

input group "Misc"
input long   InpMagic             = 20261204;

CTrade   trade;
int      hFast = INVALID_HANDLE, hSlow = INVALID_HANDLE,
         hTrend = INVALID_HANDLE, hATR = INVALID_HANDLE;
datetime lastBarTime = 0;

//+------------------------------------------------------------------+
int OnInit()
{
   if(InpFastEMA >= InpSlowEMA || InpSlowEMA >= InpTrendEMA)
   {
      Print("EMA periods must be fast < slow < trend");
      return INIT_PARAMETERS_INCORRECT;
   }
   if(InpRiskPct <= 0 || InpRiskPct > 5)
   {
      Print("Risk per trade must be between 0 and 5%");
      return INIT_PARAMETERS_INCORRECT;
   }

   hFast  = iMA(_Symbol, InpTF, InpFastEMA,  0, MODE_EMA, PRICE_CLOSE);
   hSlow  = iMA(_Symbol, InpTF, InpSlowEMA,  0, MODE_EMA, PRICE_CLOSE);
   hTrend = iMA(_Symbol, InpTF, InpTrendEMA, 0, MODE_EMA, PRICE_CLOSE);
   hATR   = iATR(_Symbol, InpTF, InpATRPeriod);
   if(hFast == INVALID_HANDLE || hSlow == INVALID_HANDLE ||
      hTrend == INVALID_HANDLE || hATR == INVALID_HANDLE)
   {
      Print("Failed to create indicator handles");
      return INIT_FAILED;
   }

   trade.SetExpertMagicNumber(InpMagic);
   trade.SetDeviationInPoints(50);
   trade.SetTypeFillingBySymbol(_Symbol);
   return INIT_SUCCEEDED;
}

void OnDeinit(const int reason)
{
   IndicatorRelease(hFast);
   IndicatorRelease(hSlow);
   IndicatorRelease(hTrend);
   IndicatorRelease(hATR);
}

//+------------------------------------------------------------------+
//| Helpers                                                          |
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

// Closed P/L and number of entries for this EA today (server time)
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

double FloatingPnL()
{
   double p = 0;
   for(int i = PositionsTotal() - 1; i >= 0; i--)
      if(PositionGetTicket(i) > 0 && IsMine())
         p += PositionGetDouble(POSITION_PROFIT) + PositionGetDouble(POSITION_SWAP);
   return p;
}

void CloseAll()
{
   for(int i = PositionsTotal() - 1; i >= 0; i--)
   {
      ulong tk = PositionGetTicket(i);
      if(tk > 0 && IsMine()) trade.PositionClose(tk);
   }
}

// True if today's loss limit is reached; closes positions when it is
bool DailyLossHit()
{
   double closed; int entries;
   TodayStats(closed, entries);
   double total    = closed + FloatingPnL();
   double startBal = AccountInfoDouble(ACCOUNT_BALANCE) - closed;
   if(startBal <= 0) return true;
   if(total <= -startBal * InpMaxDailyLossPct / 100.0)
   {
      if(CountOpen() > 0)
      {
         PrintFormat("Daily loss limit hit (%.2f). Closing positions, no more trades today.", total);
         CloseAll();
      }
      return true;
   }
   return false;
}

bool InSession()
{
   MqlDateTime t;
   TimeToStruct(TimeCurrent(), t);
   if(t.day_of_week == 0 || t.day_of_week == 6) return false;
   if(InpNoFridayLate && t.day_of_week == 5 && t.hour >= 16) return false;
   return t.hour >= InpStartHour && t.hour < InpEndHour;
}

// Lot size so that hitting the stop loses ~InpRiskPct of balance.
// Returns 0 (skip trade) if even the minimum lot would risk too much.
double LotSize(double slDist, bool isBuy, double price)
{
   double tickVal  = SymbolInfoDouble(_Symbol, SYMBOL_TRADE_TICK_VALUE_LOSS);
   if(tickVal <= 0) tickVal = SymbolInfoDouble(_Symbol, SYMBOL_TRADE_TICK_VALUE);
   double tickSize = SymbolInfoDouble(_Symbol, SYMBOL_TRADE_TICK_SIZE);
   if(tickVal <= 0 || tickSize <= 0 || slDist <= 0) return 0;

   double riskMoney  = AccountInfoDouble(ACCOUNT_BALANCE) * InpRiskPct / 100.0;
   double lossPerLot = slDist / tickSize * tickVal;
   double lots       = riskMoney / lossPerLot;

   double step = SymbolInfoDouble(_Symbol, SYMBOL_VOLUME_STEP);
   double minL = SymbolInfoDouble(_Symbol, SYMBOL_VOLUME_MIN);
   double maxL = SymbolInfoDouble(_Symbol, SYMBOL_VOLUME_MAX);
   lots = MathFloor(lots / step) * step;
   if(lots < minL)
   {
      PrintFormat("Skipped: min lot %.2f would risk more than %.2f%% of balance", minL, InpRiskPct);
      return 0;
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

void OpenTrade(bool isBuy, double atr)
{
   double ask   = SymbolInfoDouble(_Symbol, SYMBOL_ASK);
   double bid   = SymbolInfoDouble(_Symbol, SYMBOL_BID);
   double price = isBuy ? ask : bid;

   double minStop = (SymbolInfoInteger(_Symbol, SYMBOL_TRADE_STOPS_LEVEL)
                   + SymbolInfoInteger(_Symbol, SYMBOL_SPREAD)) * _Point;
   double slDist  = MathMax(atr * InpSL_ATR, minStop);

   double sl = NormalizeDouble(isBuy ? price - slDist : price + slDist, _Digits);
   double tp = NormalizeDouble(isBuy ? price + slDist * InpRR : price - slDist * InpRR, _Digits);

   double lots = LotSize(slDist, isBuy, price);
   if(lots <= 0) return;

   bool ok = isBuy ? trade.Buy(lots, _Symbol, price, sl, tp, "GoldTrendEA")
                   : trade.Sell(lots, _Symbol, price, sl, tp, "GoldTrendEA");
   if(!ok)
      PrintFormat("Order failed: %u %s", trade.ResultRetcode(), trade.ResultRetcodeDescription());
}

// Break-even at +1R, then ATR trailing stop
void ManagePositions(double atr)
{
   double stopsLvl = SymbolInfoInteger(_Symbol, SYMBOL_TRADE_STOPS_LEVEL) * _Point;
   double minMove  = atr * 0.1;   // avoid spamming tiny modifications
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

   // Entries only once per new closed bar
   datetime bt = iTime(_Symbol, InpTF, 0);
   if(bt == 0 || bt == lastBarTime) return;
   lastBarTime = bt;

   if(CountOpen() > 0 || !InSession()) return;

   double closed; int entries;
   TodayStats(closed, entries);
   if(entries >= InpMaxTradesPerDay) return;

   if(SymbolInfoInteger(_Symbol, SYMBOL_SPREAD) > InpMaxSpreadPts) return;

   double f[], s[], t[], c[];
   if(!GetBuf(hFast, f, 3) || !GetBuf(hSlow, s, 3) || !GetBuf(hTrend, t, 3)) return;
   ArraySetAsSeries(c, true);
   if(CopyClose(_Symbol, InpTF, 0, 3, c) != 3) return;

   bool longSig  = f[2] <= s[2] && f[1] > s[1] && c[1] > t[1] && s[1] > t[1];
   bool shortSig = f[2] >= s[2] && f[1] < s[1] && c[1] < t[1] && s[1] < t[1];

   if(longSig)       OpenTrade(true, atr);
   else if(shortSig) OpenTrade(false, atr);
}
//+------------------------------------------------------------------+
