import { Component, OnInit } from '@angular/core';
import { ApiService } from '../../core/services/api.service';
import { AuthService } from '../../core/services/auth.service';

declare var faceapi: any;

@Component({
  selector: 'app-users',
  template: `
    <div class="page-header">
      <div>
        <h1>Employees &amp; Credentials</h1>
        <p>{{auth.isAdmin() ? 'Manage workforce directory, shift assignments, RFID/Biometric IDs, QR badges, and Face enrollment' : 'View assigned roster, issue QR ID badges, and enroll Face IDs'}}</p>
      </div>
      <button *ngIf="auth.isAdmin()" class="btn btn-primary btn-sm" (click)="openAddModal()">Add Employee</button>
    </div>

    <div class="card">
      <div class="search-bar">
        <input class="form-control" [(ngModel)]="search" placeholder="Search by name, ID, RFID, or department..." (input)="filter()">
      </div>

      <div class="table-container">
        <table>
          <thead>
            <tr>
              <th>Employee</th>
              <th>Emp ID</th>
              <th>Shift</th>
              <th>Hardware Credentials</th>
              <th>Face ID</th>
              <th style="text-align:right">Actions</th>
            </tr>
          </thead>
          <tbody>
            <tr *ngFor="let u of filtered">
              <td>
                <div style="display:flex;align-items:center;gap:10px">
                  <div class="user-avatar-sm">{{initials(u.fullName)}}</div>
                  <div>
                    <strong>{{u.fullName}}</strong>
                    <div style="font-size:11.5px;color:#64748b">{{u.role}} · {{u.department || 'General'}}</div>
                  </div>
                </div>
              </td>
              <td><code>{{u.employeeId || '—'}}</code></td>
              <td style="font-size:12.5px;color:#475569">{{u.shiftName || 'General Shift'}}</td>
              <td class="mono" style="font-size:12px;color:#475569">
                {{u.rfidUid || '—'}} · {{u.biometricId || '—'}}
              </td>
              <td>
                <span class="status-text" [class]="u.faceDescriptor ? 'success' : 'muted'">
                  {{u.faceDescriptor ? 'Enrolled' : 'Not Set'}}
                </span>
              </td>
              <td>
                <div class="btn-group" style="justify-content:flex-end">
                  <button *ngIf="auth.isAdmin()" class="btn btn-outline btn-sm" (click)="openEditModal(u)">Edit</button>
                  <button class="btn btn-outline btn-sm" (click)="openIdCard(u)">ID Card</button>
                  <button class="btn btn-outline btn-sm" (click)="openFaceRegister(u)">Face ID</button>
                  <button *ngIf="auth.isAdmin() && u.id !== currentUserId" class="btn btn-danger btn-sm" (click)="confirmDelete(u)">Delete</button>
                </div>
              </td>
            </tr>
            <tr *ngIf="filtered.length === 0">
              <td colspan="6" style="text-align:center;color:#64748b;padding:28px">No employees match your search</td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>

    <!-- ADD / EDIT USER MODAL (ADMIN ONLY) -->
    <div class="modal-overlay" *ngIf="showFormModal" (click)="closeFormOverlay($event)">
      <div class="modal-box">
        <div class="modal-header">
          <h3>{{editingUserId ? 'Edit Employee &amp; Hardware Credentials' : 'Add New Employee'}}</h3>
          <button class="modal-close" (click)="showFormModal=false">✕</button>
        </div>
        <div *ngIf="formError" class="alert alert-error">{{formError}}</div>
        <div *ngIf="formSuccess" class="alert alert-success">{{formSuccess}}</div>

        <div class="form-row">
          <div class="form-group">
            <label>Full Name <span class="required">*</span></label>
            <input class="form-control" [(ngModel)]="formUser.fullName" placeholder="e.g. Ali Khan">
          </div>
          <div class="form-group">
            <label>Username <span class="required">*</span></label>
            <input class="form-control" [(ngModel)]="formUser.username" [disabled]="!!editingUserId" placeholder="e.g. ali123">
          </div>
        </div>

        <div class="form-row">
          <div class="form-group" *ngIf="!editingUserId">
            <label>Password <span class="required">*</span></label>
            <input class="form-control" type="password" [(ngModel)]="formUser.password" placeholder="Password">
          </div>
          <div class="form-group">
            <label>Role</label>
            <select class="form-control" [(ngModel)]="formUser.role">
              <option value="STUDENT">Employee / Student</option>
              <option value="TEACHER">Manager / Teacher</option>
              <option value="ADMIN">HR Admin</option>
            </select>
          </div>
          <div class="form-group" *ngIf="editingUserId">
            <label>Assigned Shift</label>
            <select class="form-control" [(ngModel)]="formUser.shiftId">
              <option *ngFor="let s of shifts" [value]="s.id">{{s.name}} ({{s.startTime}}–{{s.endTime}})</option>
            </select>
          </div>
        </div>

        <div class="form-row">
          <div class="form-group" *ngIf="!editingUserId">
            <label>Assigned Shift</label>
            <select class="form-control" [(ngModel)]="formUser.shiftId">
              <option *ngFor="let s of shifts" [value]="s.id">{{s.name}} ({{s.startTime}}–{{s.endTime}})</option>
            </select>
          </div>
          <div class="form-group">
            <label>Employee / Student ID</label>
            <input class="form-control" [(ngModel)]="formUser.employeeId" [disabled]="!!editingUserId" placeholder="Auto-generated if empty">
          </div>
          <div class="form-group" *ngIf="editingUserId">
            <label>Department</label>
            <input class="form-control" [(ngModel)]="formUser.department" placeholder="e.g. Computer Science">
          </div>
        </div>

        <div class="form-row" *ngIf="!editingUserId">
          <div class="form-group">
            <label>Department</label>
            <input class="form-control" [(ngModel)]="formUser.department" placeholder="e.g. Computer Science">
          </div>
          <div class="form-group">
            <label>Designation</label>
            <input class="form-control" [(ngModel)]="formUser.designation" placeholder="e.g. Software Engineer">
          </div>
        </div>

        <div class="form-row">
          <div class="form-group">
            <label>RFID Card UID (Hardware)</label>
            <input class="form-control mono" [(ngModel)]="formUser.rfidUid" placeholder="e.g. RFID-9010">
          </div>
          <div class="form-group">
            <label>Biometric Template ID (ZKTeco/eSSL)</label>
            <input class="form-control mono" [(ngModel)]="formUser.biometricId" placeholder="e.g. BIO-110">
          </div>
        </div>

        <div class="form-row">
          <div class="form-group">
            <label>Email</label>
            <input class="form-control" [(ngModel)]="formUser.email" placeholder="email@company.com">
          </div>
          <div class="form-group">
            <label>Phone</label>
            <input class="form-control" [(ngModel)]="formUser.phone" placeholder="+91 98XXX-XXXXX">
          </div>
        </div>

        <div class="btn-group">
          <button class="btn btn-primary" (click)="saveFormUser()" [disabled]="savingForm">
            {{savingForm ? 'Saving...' : (editingUserId ? 'Save Changes' : 'Create Employee')}}
          </button>
          <button class="btn btn-outline" (click)="showFormModal=false">Cancel</button>
        </div>
      </div>
    </div>

    <!-- DELETE CONFIRM MODAL -->
    <div class="modal-overlay" *ngIf="deleteTarget" (click)="closeDeleteOverlay($event)">
      <div class="modal-box" style="max-width:420px">
        <div class="modal-header">
          <h3>Remove Employee</h3>
          <button class="modal-close" (click)="deleteTarget=null">✕</button>
        </div>
        <p style="font-size:13.5px;color:#475569;margin-bottom:18px">
          Are you sure you want to remove <strong>{{deleteTarget.fullName}}</strong> ({{deleteTarget.employeeId}})?
        </p>
        <div class="btn-group">
          <button class="btn btn-danger" (click)="executeDelete()">Delete Employee</button>
          <button class="btn btn-outline" (click)="deleteTarget=null">Cancel</button>
        </div>
      </div>
    </div>

    <!-- FACE REGISTER MODAL -->
    <div class="modal-overlay" *ngIf="faceUser" (click)="closeFaceModal($event)">
      <div class="modal-box" style="max-width:500px">
        <div class="modal-header">
          <h3>Register Face — {{faceUser.fullName}}</h3>
          <button class="modal-close" (click)="closeFaceCapture()">✕</button>
        </div>

        <div *ngIf="!faceModelsLoaded && !faceError" style="text-align:center;padding:28px">
          <div class="loading-spinner" style="margin:0 auto"></div>
          <p style="color:#475569;margin-top:14px;font-weight:500">Loading Face Recognition Models...</p>
          <div class="progress-bar" style="margin-top:12px"><div class="progress-fill" [style.width]="modelLoadProgress+'%'"></div></div>
          <p class="mono" style="font-size:12px;color:#2563eb;margin-top:6px">{{modelLoadProgress}}%</p>
        </div>

        <div *ngIf="faceError && !faceModelsLoaded" class="alert alert-error">{{faceError}}</div>

        <div *ngIf="faceModelsLoaded">
          <p style="font-size:13px;color:#64748b;margin-bottom:12px">
            Look directly at the camera. When your face is detected, click <strong>Capture &amp; Save</strong>.
          </p>
          <div class="camera-view">
            <video id="face-video" autoplay muted playsinline></video>
            <canvas id="face-canvas"></canvas>
            <div *ngIf="faceDetected" class="face-status-overlay success">Face detected</div>
            <div *ngIf="!faceDetected && faceStreamActive" class="face-status-overlay waiting">Position face in frame</div>
          </div>

          <div *ngIf="faceError" class="alert alert-error">{{faceError}}</div>
          <div *ngIf="faceSaveSuccess" class="alert alert-success">Face registered successfully.</div>

          <div class="btn-group">
            <button class="btn btn-primary" (click)="captureFace()" [disabled]="!faceDetected || savingFace">
              {{savingFace ? 'Saving...' : 'Capture & Save'}}
            </button>
            <button class="btn btn-outline" (click)="closeFaceCapture()">Cancel</button>
          </div>
        </div>
      </div>
    </div>

    <!-- ID CARD MODAL -->
    <div class="modal-overlay" *ngIf="selectedUser" (click)="closeCard($event)">
      <div class="modal-box" style="max-width:400px;text-align:center">
        <div class="modal-header no-print">
          <h3>Smart ID &amp; RFID Badge</h3>
          <button class="modal-close" (click)="selectedUser=null">✕</button>
        </div>

        <div class="id-card" id="printable-card">
          <div class="id-card-header">
            <h3>ATTENDANCEIQ</h3>
            <p>{{selectedUser.role}} ACCESS &amp; ATTENDANCE BADGE</p>
            <div class="id-card-avatar">{{initials(selectedUser.fullName)}}</div>
          </div>
          <div class="id-card-body">
            <div class="id-card-name">{{selectedUser.fullName}}</div>
            <div class="id-card-role">{{selectedUser.designation || selectedUser.role}}</div>
            <div class="id-card-info">
              <div class="id-card-field">
                <label>Emp / Student ID</label>
                <p class="mono">{{selectedUser.employeeId || 'N/A'}}</p>
              </div>
              <div class="id-card-field">
                <label>Department</label>
                <p>{{selectedUser.department || 'N/A'}}</p>
              </div>
              <div class="id-card-field">
                <label>RFID UID</label>
                <p class="mono">{{selectedUser.rfidUid || 'N/A'}}</p>
              </div>
              <div class="id-card-field">
                <label>Biometric ID</label>
                <p class="mono">{{selectedUser.biometricId || 'N/A'}}</p>
              </div>
            </div>
            <div class="id-card-qr">
              <div *ngIf="loadingQr" style="padding:20px;color:#64748b;font-size:13px">Generating QR code...</div>
              <img *ngIf="qrBase64" [src]="'data:image/png;base64,'+qrBase64" alt="Employee QR Code">
              <p>Scan at QR Kiosk or Biometric Terminal</p>
            </div>
          </div>
          <div class="id-card-footer">
            {{selectedUser.email || 'attendanceiq.system'}}
          </div>
        </div>

        <div class="btn-group no-print" style="margin-top:16px;justify-content:center">
          <button class="btn btn-primary" (click)="printCard()">Print Badge</button>
          <button class="btn btn-outline" (click)="selectedUser=null">Close</button>
        </div>
      </div>
    </div>
  `
})
export class UsersComponent implements OnInit {
  users: any[] = [];
  filtered: any[] = [];
  shifts: any[] = [];
  search = '';
  currentUserId: number | null = null;

  showFormModal = false;
  editingUserId: number | null = null;
  formError = '';
  formSuccess = '';
  savingForm = false;
  formUser: any = this.emptyForm();

  deleteTarget: any = null;
  selectedUser: any = null;
  qrBase64 = '';
  loadingQr = false;

  faceUser: any = null;
  faceModelsLoaded = false;
  modelLoadProgress = 0;
  faceDetected = false;
  faceStreamActive = false;
  faceError = '';
  faceSaveSuccess = false;
  savingFace = false;
  private faceStream: MediaStream | null = null;
  private faceDetectInterval: any = null;

  constructor(private api: ApiService, public auth: AuthService) {}

  ngOnInit() {
    this.currentUserId = this.auth.getUser()?.userId || null;
    this.loadUsers();
    this.api.getShifts().subscribe(s => this.shifts = s);
  }

  emptyForm() {
    return {
      fullName: '', username: '', password: '', role: 'STUDENT',
      employeeId: '', department: '', designation: '',
      email: '', phone: '', shiftId: 1, rfidUid: '', biometricId: ''
    };
  }

  loadUsers() {
    this.api.getUsers().subscribe(r => { this.users = r; this.filter(); });
  }

  filter() {
    const q = this.search.toLowerCase().trim();
    this.filtered = this.users.filter(u =>
      !q ||
      u.fullName?.toLowerCase().includes(q) ||
      u.employeeId?.toLowerCase().includes(q) ||
      u.department?.toLowerCase().includes(q) ||
      u.rfidUid?.toLowerCase().includes(q) ||
      u.biometricId?.toLowerCase().includes(q)
    );
  }

  openAddModal() {
    this.editingUserId = null;
    this.formUser = this.emptyForm();
    if (this.shifts.length) this.formUser.shiftId = this.shifts[0].id;
    this.formError = '';
    this.formSuccess = '';
    this.showFormModal = true;
  }

  openEditModal(u: any) {
    this.editingUserId = u.id;
    this.formUser = { ...u };
    this.formError = '';
    this.formSuccess = '';
    this.showFormModal = true;
  }

  saveFormUser() {
    if (!this.formUser.fullName || !this.formUser.username || (!this.editingUserId && !this.formUser.password)) {
      this.formError = 'Full name, username, and password are required'; return;
    }
    this.savingForm = true;
    this.formError = '';

    const obs = this.editingUserId
      ? this.api.updateUser(this.editingUserId, this.formUser)
      : this.api.createUser(this.formUser);

    obs.subscribe({
      next: () => {
        this.savingForm = false;
        this.formSuccess = this.editingUserId ? 'Employee updated.' : 'Employee created.';
        this.loadUsers();
        setTimeout(() => { this.showFormModal = false; this.formSuccess = ''; }, 1000);
      },
      error: (e: any) => {
        this.savingForm = false;
        this.formError = e.error?.message || 'Could not save employee';
      }
    });
  }

  confirmDelete(u: any) { this.deleteTarget = u; }
  executeDelete() {
    if (!this.deleteTarget) return;
    this.api.deleteUser(this.deleteTarget.id).subscribe(() => {
      this.deleteTarget = null;
      this.loadUsers();
    });
  }

  openIdCard(user: any) {
    this.selectedUser = user; this.qrBase64 = ''; this.loadingQr = true;
    this.api.getUserQr(user.id).subscribe({
      next: (r: any) => { this.qrBase64 = r.imageBase64; this.loadingQr = false; },
      error: () => this.loadingQr = false
    });
  }

  printCard() {
    window.print();
  }

  async openFaceRegister(user: any) {
    this.faceUser = user;
    this.faceError = '';
    this.faceSaveSuccess = false;
    this.faceDetected = false;
    this.faceModelsLoaded = false;
    this.modelLoadProgress = 0;
    await this.loadFaceModels();
    await this.startFaceCamera();
  }

  async loadFaceModels() {
    if (typeof faceapi === 'undefined') {
      this.faceError = 'Face API library not loaded. Please refresh the page.'; return;
    }
    try {
      this.modelLoadProgress = 15;
      const MODEL_URL = '/assets/models';
      await faceapi.nets.tinyFaceDetector.loadFromUri(MODEL_URL);
      this.modelLoadProgress = 50;
      await faceapi.nets.faceLandmark68TinyNet.loadFromUri(MODEL_URL);
      this.modelLoadProgress = 85;
      await faceapi.nets.faceRecognitionNet.loadFromUri(MODEL_URL);
      this.modelLoadProgress = 100;
      this.faceModelsLoaded = true;
    } catch (e: any) {
      this.faceError = 'Failed to load AI models: ' + e.message;
    }
  }

  async startFaceCamera() {
    try {
      this.faceStream = await navigator.mediaDevices.getUserMedia({ video: { width: 640, height: 480, facingMode: 'user' } });
      setTimeout(() => {
        const video = document.getElementById('face-video') as HTMLVideoElement;
        if (video) {
          video.srcObject = this.faceStream;
          video.onloadedmetadata = () => {
            this.faceStreamActive = true;
            this.startFaceDetection(video);
          };
        }
      }, 300);
    } catch {
      this.faceError = 'Camera access denied. HTTPS is required for face recognition.';
    }
  }

  startFaceDetection(video: HTMLVideoElement) {
    const canvas = document.getElementById('face-canvas') as HTMLCanvasElement;
    this.faceDetectInterval = setInterval(async () => {
      if (!this.faceModelsLoaded || !video || video.readyState < 2) return;
      try {
        const detection = await faceapi.detectSingleFace(video, new faceapi.TinyFaceDetectorOptions());
        this.faceDetected = !!detection;
        if (canvas) {
          canvas.width = video.videoWidth;
          canvas.height = video.videoHeight;
          const ctx = canvas.getContext('2d');
          if (ctx) {
            ctx.clearRect(0, 0, canvas.width, canvas.height);
            if (detection) {
              const box = detection.box;
              ctx.strokeStyle = '#16a34a';
              ctx.lineWidth = 3;
              ctx.strokeRect(box.x, box.y, box.width, box.height);
            }
          }
        }
      } catch {}
    }, 300);
  }

  async captureFace() {
    const video = document.getElementById('face-video') as HTMLVideoElement;
    if (!video || !this.faceDetected) return;
    this.savingFace = true; this.faceError = '';
    try {
      const detection = await faceapi
        .detectSingleFace(video, new faceapi.TinyFaceDetectorOptions())
        .withFaceLandmarks(true)
        .withFaceDescriptor();
      if (!detection) {
        this.faceError = 'Face not detected. Please try again.'; this.savingFace = false; return;
      }
      const descriptor = Array.from(detection.descriptor as Float32Array);
      this.api.saveFaceDescriptor(this.faceUser.id, JSON.stringify(descriptor)).subscribe({
        next: () => {
          this.savingFace = false; this.faceSaveSuccess = true;
          this.loadUsers();
          setTimeout(() => this.closeFaceCapture(), 1500);
        },
        error: (e: any) => {
          this.savingFace = false;
          this.faceError = 'Could not save face data: ' + (e.error?.message || 'Server error');
        }
      });
    } catch (e: any) {
      this.savingFace = false;
      this.faceError = 'Face capture failed: ' + e.message;
    }
  }

  closeFaceCapture() {
    if (this.faceDetectInterval) { clearInterval(this.faceDetectInterval); this.faceDetectInterval = null; }
    if (this.faceStream) { this.faceStream.getTracks().forEach(t => t.stop()); this.faceStream = null; }
    this.faceUser = null;
    this.faceStreamActive = false;
    this.faceDetected = false;
  }

  closeFaceModal(e: MouseEvent) {
    if ((e.target as Element).classList.contains('modal-overlay')) this.closeFaceCapture();
  }
  closeFormOverlay(e: MouseEvent) {
    if ((e.target as Element).classList.contains('modal-overlay')) this.showFormModal = false;
  }
  closeDeleteOverlay(e: MouseEvent) {
    if ((e.target as Element).classList.contains('modal-overlay')) this.deleteTarget = null;
  }
  closeCard(e: MouseEvent) {
    if ((e.target as Element).classList.contains('modal-overlay')) this.selectedUser = null;
  }

  initials(name: string): string {
    if (!name) return '?';
    return name.split(' ').map(n => n[0]).join('').toUpperCase().slice(0, 2);
  }
}
