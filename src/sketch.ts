export const SKETCH = `// Auto-Pothole Fixer (ANS) - Arduino Mega survey node
// Prints one JSON line per second over USB (Serial) and BLE module (Serial2: HM-10 / HC-08).
// GPS NEO-6M on Serial1 (RX1=19). Needs library: TinyGPSPlus. Lat/lng are sent ONLY when GPS has a fix.
#include <TinyGPS++.h>
TinyGPSPlus gps;
const int TRIG = 7, ECHO = 6, REAR = 5;            // HC-SR04 + rear traffic sensor (digital)
const int AX = A0, AY = A1, AZ = A2, SOIL = A3, BATT = A4;
const float ZERO = 337.0, PER_G = 67.5;            // ADXL335 on 3.3V, 5V ADC: calibrate on your board
bool estop = false;
unsigned long lastSend = 0;

long readDistCm() {
  digitalWrite(TRIG, LOW); delayMicroseconds(2);
  digitalWrite(TRIG, HIGH); delayMicroseconds(10); digitalWrite(TRIG, LOW);
  long us = pulseIn(ECHO, HIGH, 30000);
  return us == 0 ? -1 : us / 58;
}
float readJolt() {
  float x = (analogRead(AX) - ZERO) / PER_G, y = (analogRead(AY) - ZERO) / PER_G, z = (analogRead(AZ) - ZERO) / PER_G;
  return fabs(sqrt(x * x + y * y + z * z) - 1.0);
}
void emit(Stream &s) {
  int soil = map(analogRead(SOIL), 1023, 300, 0, 100); soil = constrain(soil, 0, 100);
  int batt = map(analogRead(BATT), 600, 860, 0, 100);  batt = constrain(batt, 0, 100);
  s.print("{\\"jolt\\":"); s.print(readJolt(), 2);
  if (gps.location.isValid()) { s.print(",\\"lat\\":"); s.print(gps.location.lat(), 6); s.print(",\\"lng\\":"); s.print(gps.location.lng(), 6); }
  long d = readDistCm(); if (d >= 0) { s.print(",\\"dist\\":"); s.print(d); }
  s.print(",\\"soil\\":"); s.print(soil);
  s.print(",\\"batt\\":"); s.print(batt);
  s.print(",\\"rear\\":"); s.print(digitalRead(REAR) == LOW ? 1 : 0);
  s.print(",\\"estop\\":"); s.print(estop ? 1 : 0);
  s.println("}");
}
void handle(String c, Stream &s) {
  c.trim(); c.toUpperCase();
  if (c == "PING") s.println("PONG");
  else if (c == "STATUS") emit(s);
  else if (c == "EMERGENCY STOP") { estop = true; s.println("ESTOP:1"); }
  else if (c == "RESET") { estop = false; s.println("ESTOP:0"); }
}
void setup() {
  pinMode(TRIG, OUTPUT); pinMode(ECHO, INPUT); pinMode(REAR, INPUT_PULLUP);
  Serial.begin(9600); Serial1.begin(9600); Serial2.begin(9600);
}
void loop() {
  while (Serial1.available()) gps.encode(Serial1.read());
  if (Serial.available()) handle(Serial.readStringUntil('\\n'), Serial);
  if (Serial2.available()) handle(Serial2.readStringUntil('\\n'), Serial2);
  if (millis() - lastSend >= 1000) { lastSend = millis(); emit(Serial); emit(Serial2); }
}
`;
