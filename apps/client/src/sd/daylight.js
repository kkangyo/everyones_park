// 고정 KST(UTC+9). 접속 기기의 시간대와 무관하게 같은 시간에 낮과 밤이 바뀐다.
export function parkDaylight(timestamp = Date.now()) {
  const hour = ((timestamp / 3600000 + 9) % 24 + 24) % 24;
  const smooth = (t) => t * t * (3 - 2 * t);
  if (hour < 6 || hour >= 19) return 0;
  if (hour < 7) return smooth(hour - 6);
  if (hour < 18) return 1;
  return 1 - smooth(hour - 18);
}
