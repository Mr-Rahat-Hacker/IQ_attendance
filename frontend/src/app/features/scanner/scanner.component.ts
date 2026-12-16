import { Component, OnInit, OnDestroy, AfterViewInit } from '@angular/core';
import { ApiService } from '../../core/services/api.service';

declare var Html5QrcodeScanner: any;
declare var faceapi: any;

@Component({
  selector: 'app-scanner',
  template: `
    <div class="page-header">
      <div>
        <h1>Attendance Kiosk &amp; Scanner</h1>
        <p>Capture IN/OUT punches via QR Code, Face Recognition, or Manual/RFID lookup</p>
      </div>
    </div>

    <div class="scanner-container">
      <div class="card">
        <div class="card-title">Kiosk Configuration</div>
        <div class="form-row-3">
          <div class="form-group">
            <label>Subject / Shift Tag</label>
            <input class="form-control" [(ngModel)]="subject" placeholder="e.g. Morning Shift, Lab A">
          </div>
          <div class="form-group">
            <label>Punch Direction</label>
            <select class="form-control" [(ngModel)]="punchType">
              <option value="AUTO">Auto Detect (IN / OUT)</option>
              <option value="IN">Force Check-In</option>
              <option value="OUT">Force Check-Out</option>
            </select>
          </div>
          <div class="form-group">
            <label>Scan Mode</label>
            <div class="mode-tabs">
              <button [class.active]="mode==='camera'" (click)="switchMode('camera')">QR Camera</button>
              <button [class.active]="mode==='face'" (click)="switchMode('face')">Face ID</button>
              <button [class.active]="mode==='manual'" (click)="switchMode('manual')">Manual</button>
            </div>
          </div>
        </div>
      </div>

      <!-- QR CAMERA -->
      <div class="card" *ngIf="mode === 'camera'">
        <div class="card-title">QR Code Scanner</div>
        <p style="font-size:13px;color:#64748b;margin-bottom:14px">Point the camera at an employee or student QR ID card</p>
        <div id="qr-reader"></div>
        <div *ngIf="cameraError" class="alert alert-error" style="margin-top:12px">{{cameraError}}</div>
      </div>

      <!-- FACE ID -->
      <div class="card" *ngIf="mode === 'face'">
        <div class="card-header">
          <div class="card-title">Face Recognition Terminal</div>
          <span class="status-text" [class]="faceModelsLoaded ? 'success' : 'info'">
            {{faceModelsLoaded ? 'Models Loaded' : (faceLoadError ? 'Error' : 'Loading...')}}
          </span>
        </div>

        <div *ngIf="!faceModelsLoaded && !faceLoadError" style="padding:28px;text-align:center">
          <div class="loading-spinner" style="margin:0 auto 14px"></div>
          <p style="color:#475569;font-weight:500">Initializing Face Recognition Models</p>
          <div class="progress-bar" style="margin-top:12px"><div class="progress-fill" [style.width]="faceLoadProgress+'%'"></div></div>
          <p class="mono" style="font-size:12px;color:#2563eb;margin-top:6px">{{faceLoadProgress}}%</p>
        </div>

        <div *ngIf="faceLoadError" style="padding:20px;text-align:center">
          <div class="alert alert-error">{{faceLoadError}}</div>
          <button class="btn btn-primary btn-sm" (click)="initFaceMode()">Retry</button>
        </div>

        <div *ngIf="faceModelsLoaded && knownFaces.length === 0" class="alert alert-info">
          No faces registered yet. Go to <strong>Employees</strong> and click <strong>Face ID</strong> to enroll a face first.
        </div>

        <div *ngIf="faceModelsLoaded && knownFaces.length > 0">
          <p style="font-size:13px;color:#64748b;margin-bottom:12px">
            Automatic recognition active for <strong>{{knownFaces.length}}</strong> enrolled face{{knownFaces.length !== 1 ? 's' : ''}}.
          </p>
          <div class="camera-view" style="max-height:380px">
            <video id="face-scan-video" autoplay muted playsinline></video>
            <canvas id="face-scan-canvas"></canvas>
            <div *ngIf="liveMatch" class="face-overlay-badge success">{{liveMatch.fullName}}</div>
            <div *ngIf="scanning && !liveMatch" class="face-overlay-badge scanning">Scanning...</div>
          </div>
          <div *ngIf="faceError" class="alert alert-error" style="margin-top:12px">{{faceError}}</div>
        </div>
      </div>

      <!-- MANUAL / RFID / BIO ID -->
      <div class="card" *ngIf="mode === 'manual'">
        <div class="card-title">Manual / Badge Entry</div>
        <p style="font-size:13px;color:#64748b;margin-bottom:14px">
          Enter Username, Employee ID (<code>STU1001</code>), RFID UID (<code>RFID-9003</code>), or Biometric ID (<code>BIO-103</code>)
        </p>
        <div class="form-group">
          <label>Credential / QR Payload</label>
          <input class="form-control" [(ngModel)]="manualValue" placeholder="e.g. student1, STU1001, or RFID-9003" (keyup.enter)="markManual()">
        </div>
        <button class="btn btn-primary" (click)="markManual()" [disabled]="!manualValue || marking">
          {{marking ? 'Recording Punch...' : 'Record Punch'}}
        </button>
      </div>

      <!-- RESULT -->
      <div *ngIf="lastResult" class="scan-result" [class.error]="lastResult.error">
        <h4>{{lastResult.error ? 'Punch Rejected' : ('Punch Recorded — ' + (lastResult.punchType || 'IN'))}}</h4>
        <p *ngIf="!lastResult.error">
          <strong>{{lastResult.student?.fullName}}</strong> · {{lastResult.student?.employeeId}} · {{lastResult.student?.department || 'General'}}<br>
          Status: <strong>{{lastResult.status}}</strong> · Source: {{lastResult.method}} · <span class="mono">{{formatDate(lastResult.scannedAt)}}</span>
        </p>
        <p *ngIf="lastResult.error">{{lastResult.message}}</p>
      </div>

      <!-- SESSION LOG -->
      <div class="card" *ngIf="scanLog.length">
        <div class="card-header">
          <div class="card-title">Kiosk Session Log</div>
          <span style="font-size:12px;color:#64748b">{{scanLog.length}} punches captured</span>
        </div>
        <div class="table-container">
          <table>
            <thead>
              <tr>
                <th>Employee</th>
                <th>ID</th>
                <th>Punch</th>
                <th>Status</th>
                <th>Method</th>
                <th>Time</th>
              </tr>
            </thead>
            <tbody>
              <tr *ngFor="let s of scanLog">
                <td><strong>{{s.student?.fullName}}</strong></td>
                <td><code>{{s.student?.employeeId || '—'}}</code></td>
                <td><span class="status-text" [class]="s.punchType === 'OUT' ? 'info' : 'success'">{{s.punchType || 'IN'}}</span></td>
                <td><span class="status-text" [class]="s.status === 'LATE' ? 'warning' : 'success'">{{s.status || 'ON_TIME'}}</span></td>
                <td>{{s.method}}</td>
                <td class="mono">{{formatDate(s.scannedAt)}}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </div>
  `
})
export class ScannerComponent implements OnInit, OnDestroy, AfterViewInit {
  mode = 'camera';
  subject = '';
  punchType = 'AUTO';
  manualValue = '';
  marking = false;
  lastResult: any = null;
  scanLog: any[] = [];
  cameraError = '';
  private scanner: any = null;

  faceModelsLoaded = false;
  faceLoadProgress = 0;
  faceLoadError = '';
  faceError = '';
  knownFaces: any[] = [];
  liveMatch: any = null;
  scanning = false;
  private faceMatcher: any = null;
  private faceStream: MediaStream | null = null;
  private faceDetectInterval: any = null;
  private lastMatchedUsername = '';
  private matchCooldown = false;

  constructor(private api: ApiService) {}
  ngOnInit() {}
  ngAfterViewInit() { if (this.mode === 'camera') this.initCamera(); }

  initCamera() {
    setTimeout(() => {
      try {
        if (typeof Html5QrcodeScanner === 'undefined') {
          this.cameraError = 'QR library not loaded. Please use Manual mode.'; return;
        }
        this.scanner = new Html5QrcodeScanner('qr-reader', { fps: 10, qrbox: 250, rememberLastUsedCamera: true }, false);
        this.scanner.render((decodedText: string) => this.onScan(decodedText, 'QR Scan'), () => {});
      } catch {
        this.cameraError = 'Camera access denied. Please allow camera permissions or use Manual mode.';
      }
    }, 300);
  }

  async initFaceMode() {
    this.faceLoadError = '';
    this.faceModelsLoaded = false;
    this.faceLoadProgress = 0;
    if (typeof faceapi === 'undefined') {
      this.faceLoadError = 'Face API not loaded. Please refresh the page.'; return;
    }
    try {
      const MODEL_URL = '/assets/models';
      this.faceLoadProgress = 10;
      await faceapi.nets.tinyFaceDetector.loadFromUri(MODEL_URL);
      this.faceLoadProgress = 45;
      await faceapi.nets.faceLandmark68TinyNet.loadFromUri(MODEL_URL);
      this.faceLoadProgress = 75;
      await faceapi.nets.faceRecognitionNet.loadFromUri(MODEL_URL);
      this.faceLoadProgress = 90;
      await this.loadKnownFaces();
      this.faceLoadProgress = 100;
      this.faceModelsLoaded = true;
      setTimeout(() => this.startFaceCamera(), 300);
    } catch (e: any) {
      this.faceLoadError = 'Failed to load AI models: ' + e.message;
    }
  }

  async loadKnownFaces() {
    return new Promise<void>((resolve) => {
      this.api.getFaceDescriptors().subscribe({
        next: (users: any[]) => {
          this.knownFaces = users;
          if (users.length > 0) {
            const labeled = users.map(u => {
              const arr = new Float32Array(JSON.parse(u.descriptor) as number[]);
              return new faceapi.LabeledFaceDescriptors(u.username, [arr]);
            });
            this.faceMatcher = new faceapi.FaceMatcher(labeled, 0.5);
          }
          resolve();
        },
        error: () => resolve()
      });
    });
  }

  async startFaceCamera() {
    try {
      this.faceStream = await navigator.mediaDevices.getUserMedia({ video: { width: 640, height: 480, facingMode: 'user' } });
      const video = document.getElementById('face-scan-video') as HTMLVideoElement;
      if (video) {
        video.srcObject = this.faceStream;
        video.onloadedmetadata = () => { this.scanning = true; this.startFaceLoop(video); };
      }
    } catch {
      this.faceError = 'Camera access denied. HTTPS is required for Face Recognition.';
    }
  }

  startFaceLoop(video: HTMLVideoElement) {
    const canvas = document.getElementById('face-scan-canvas') as HTMLCanvasElement;
    this.faceDetectInterval = setInterval(async () => {
      if (!this.faceModelsLoaded || !this.faceMatcher || video.readyState < 2 || this.matchCooldown) return;
      try {
        const detections = await faceapi
          .detectAllFaces(video, new faceapi.TinyFaceDetectorOptions())
          .withFaceLandmarks(true)
          .withFaceDescriptors();

        if (canvas) {
          canvas.width = video.videoWidth || 640;
          canvas.height = video.videoHeight || 480;
          const ctx = canvas.getContext('2d');
          if (ctx) {
            ctx.clearRect(0, 0, canvas.width, canvas.height);
            for (const det of detections) {
              const match = this.faceMatcher.findBestMatch(det.descriptor);
              const isKnown = match.label !== 'unknown';
              const box = det.detection.box;

              ctx.strokeStyle = isKnown ? '#16a34a' : '#dc2626';
              ctx.lineWidth = 3;
              ctx.strokeRect(box.x, box.y, box.width, box.height);

              const label = isKnown
                ? (this.knownFaces.find(f => f.username === match.label)?.fullName || match.label)
                : 'Unknown';
              ctx.fillStyle = isKnown ? 'rgba(22,163,74,0.88)' : 'rgba(220,38,38,0.88)';
              ctx.fillRect(box.x, box.y - 24, box.width, 24);
              ctx.fillStyle = 'white';
              ctx.font = '600 12px Plus Jakarta Sans, sans-serif';
              ctx.fillText(label, box.x + 6, box.y - 6);

              if (isKnown && match.distance < 0.5) {
                const user = this.knownFaces.find(f => f.username === match.label);
                if (user && user.username !== this.lastMatchedUsername) {
                  this.liveMatch = user;
                  this.triggerFaceAttendance(user);
                }
              }
            }
            if (detections.length === 0) this.liveMatch = null;
          }
        }
      } catch {}
    }, 500);
  }

  triggerFaceAttendance(user: any) {
    if (this.marking || this.matchCooldown) return;
    this.matchCooldown = true;
    this.lastMatchedUsername = user.username;
    this.onScan(user.username, 'Face ID');
    setTimeout(() => {
      this.matchCooldown = false;
      this.lastMatchedUsername = '';
      this.liveMatch = null;
    }, 8000);
  }

  switchMode(m: string) {
    this.stopFaceCamera();
    this.mode = m;
    if (this.scanner) { try { this.scanner.clear(); } catch {} this.scanner = null; }
    if (m === 'camera') setTimeout(() => this.initCamera(), 200);
    if (m === 'face') setTimeout(() => this.initFaceMode(), 200);
  }

  stopFaceCamera() {
    if (this.faceDetectInterval) { clearInterval(this.faceDetectInterval); this.faceDetectInterval = null; }
    if (this.faceStream) { this.faceStream.getTracks().forEach(t => t.stop()); this.faceStream = null; }
    this.faceModelsLoaded = false;
    this.faceLoadProgress = 0;
    this.scanning = false;
    this.liveMatch = null;
  }

  onScan(qrValue: string, method: string = 'QR Scan') {
    if (this.marking) return;
    this.marking = true;
    this.api.scanAttendance(qrValue, this.subject, this.punchType, method).subscribe({
      next: (r: any) => {
        this.lastResult = r;
        this.scanLog.unshift(r);
        this.marking = false;
        setTimeout(() => this.lastResult = null, 5000);
      },
      error: (e: any) => {
        this.lastResult = { error: true, message: e.error?.message || 'Could not record punch.' };
        this.marking = false;
        setTimeout(() => this.lastResult = null, 4000);
      }
    });
  }

  markManual() {
    if (!this.manualValue) return;
    this.onScan(this.manualValue, 'Manual Entry');
    this.manualValue = '';
  }

  formatDate(dt: string): string {
    if (!dt) return '—';
    return new Date(dt).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  }

  ngOnDestroy() {
    if (this.scanner) { try { this.scanner.clear(); } catch {} }
    this.stopFaceCamera();
  }
}
