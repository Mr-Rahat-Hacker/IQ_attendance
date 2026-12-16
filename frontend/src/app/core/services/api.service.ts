import { Injectable } from '@angular/core';
import { HttpClient, HttpHeaders } from '@angular/common/http';
import { AuthService } from './auth.service';

@Injectable({ providedIn: 'root' })
export class ApiService {
  baseUrl = '/api';
  constructor(private http: HttpClient, private auth: AuthService) {}

  private headers() {
    const token = this.auth.getToken();
    return token ? new HttpHeaders({ Authorization: `Bearer ${token}` }) : new HttpHeaders();
  }

  // Auth
  login(data: any) { return this.http.post(`${this.baseUrl}/auth/login`, data); }
  register(data: any) { return this.http.post(`${this.baseUrl}/auth/register`, data); }

  // Users / Employees
  getUsers() { return this.http.get<any[]>(`${this.baseUrl}/users`, { headers: this.headers() }); }
  createUser(data: any) { return this.http.post<any>(`${this.baseUrl}/users`, data, { headers: this.headers() }); }
  updateUser(id: number, data: any) { return this.http.put<any>(`${this.baseUrl}/users/${id}`, data, { headers: this.headers() }); }
  deleteUser(id: number) { return this.http.delete(`${this.baseUrl}/users/${id}`, { headers: this.headers() }); }
  saveFaceDescriptor(userId: number, descriptor: string) {
    return this.http.post<any>(`${this.baseUrl}/users/${userId}/face-descriptor`, { descriptor }, { headers: this.headers() });
  }
  getFaceDescriptors() { return this.http.get<any[]>(`${this.baseUrl}/users/face-descriptors`, { headers: this.headers() }); }

  // QR
  getUserQr(id: number) { return this.http.get<any>(`${this.baseUrl}/qr/user/${id}`, { headers: this.headers() }); }
  generateQr(value: string) { return this.http.post<any>(`${this.baseUrl}/qr/generate`, { value }, { headers: this.headers() }); }

  // Attendance & Web Clock-in
  scanAttendance(qrValue: string, subject: string, punchType: string = 'AUTO', method: string = 'QR Scan') {
    return this.http.post<any>(`${this.baseUrl}/attendance/scan`, { qrValue, subject, punchType, method }, { headers: this.headers() });
  }
  webPunch(payload: any) { return this.http.post<any>(`${this.baseUrl}/attendance/punch`, payload, { headers: this.headers() }); }
  myAttendanceStatus(userId?: number) {
    const q = userId ? `?userId=${userId}` : '';
    return this.http.get<any>(`${this.baseUrl}/attendance/my-status${q}`, { headers: this.headers() });
  }
  attendanceList(date?: string) {
    const q = date ? `?date=${encodeURIComponent(date)}` : '';
    return this.http.get<any[]>(`${this.baseUrl}/attendance${q}`, { headers: this.headers() });
  }
  dailySummary(date?: string) {
    const q = date ? `?date=${encodeURIComponent(date)}` : '';
    return this.http.get<any[]>(`${this.baseUrl}/attendance/daily-summary${q}`, { headers: this.headers() });
  }
  monthlyMuster(month?: string) {
    const q = month ? `?month=${encodeURIComponent(month)}` : '';
    return this.http.get<any>(`${this.baseUrl}/attendance/muster${q}`, { headers: this.headers() });
  }

  downloadFile(url: string, filename: string) {
    this.http.get(url, { headers: this.headers(), responseType: 'blob' }).subscribe(blob => {
      const link = document.createElement('a');
      const objUrl = URL.createObjectURL(blob);
      link.href = objUrl;
      link.download = filename;
      link.click();
      setTimeout(() => URL.revokeObjectURL(objUrl), 2000);
    });
  }

  // Dashboard
  dashboardSummary() { return this.http.get<any>(`${this.baseUrl}/dashboard/summary`, { headers: this.headers() }); }
  dashboardDaily() { return this.http.get<any[]>(`${this.baseUrl}/dashboard/daily`, { headers: this.headers() }); }
  dashboardByDept() { return this.http.get<any[]>(`${this.baseUrl}/dashboard/by-department`, { headers: this.headers() }); }
  recentAttendance() { return this.http.get<any[]>(`${this.baseUrl}/dashboard/recent`, { headers: this.headers() }); }

  // Shifts & Policies
  getShifts() { return this.http.get<any[]>(`${this.baseUrl}/shifts`, { headers: this.headers() }); }
  createShift(data: any) { return this.http.post<any>(`${this.baseUrl}/shifts`, data, { headers: this.headers() }); }
  deleteShift(id: number) { return this.http.delete(`${this.baseUrl}/shifts/${id}`, { headers: this.headers() }); }
  getPolicies() { return this.http.get<any>(`${this.baseUrl}/policies`, { headers: this.headers() }); }
  updatePolicies(data: any) { return this.http.put<any>(`${this.baseUrl}/policies`, data, { headers: this.headers() }); }
  addHoliday(data: any) { return this.http.post<any>(`${this.baseUrl}/policies/holidays`, data, { headers: this.headers() }); }
  deleteHoliday(id: number) { return this.http.delete(`${this.baseUrl}/policies/holidays/${id}`, { headers: this.headers() }); }

  // Leaves & Regularizations
  getLeaves(userId?: number) {
    const q = userId ? `?userId=${userId}` : '';
    return this.http.get<any[]>(`${this.baseUrl}/leaves${q}`, { headers: this.headers() });
  }
  applyLeave(data: any) { return this.http.post<any>(`${this.baseUrl}/leaves`, data, { headers: this.headers() }); }
  updateLeaveStatus(id: number, status: string, reviewedBy: string, reviewNote: string = '') {
    return this.http.patch<any>(`${this.baseUrl}/leaves/${id}/status`, { status, reviewedBy, reviewNote }, { headers: this.headers() });
  }

  getRegularizations(userId?: number) {
    const q = userId ? `?userId=${userId}` : '';
    return this.http.get<any[]>(`${this.baseUrl}/regularizations${q}`, { headers: this.headers() });
  }
  submitRegularization(data: any) { return this.http.post<any>(`${this.baseUrl}/regularizations`, data, { headers: this.headers() }); }
  updateRegularizationStatus(id: number, status: string, reviewedBy: string, reviewNote: string = '') {
    return this.http.patch<any>(`${this.baseUrl}/regularizations/${id}/status`, { status, reviewedBy, reviewNote }, { headers: this.headers() });
  }

  // Hardware Biometric / RFID / Kiosk Devices
  getDevices() { return this.http.get<any[]>(`${this.baseUrl}/devices`, { headers: this.headers() }); }
  registerDevice(data: any) { return this.http.post<any>(`${this.baseUrl}/devices`, data, { headers: this.headers() }); }
  deleteDevice(id: number) { return this.http.delete(`${this.baseUrl}/devices/${id}`, { headers: this.headers() }); }
  pingDevice(id: number) { return this.http.post<any>(`${this.baseUrl}/devices/${id}/heartbeat`, {}, { headers: this.headers() }); }
  simulateHardwarePunch(apiKey: string, payload: any) {
    const hdrs = new HttpHeaders({ 'x-device-key': apiKey });
    return this.http.post<any>(`${this.baseUrl}/devices/punch`, payload, { headers: hdrs });
  }
  syncDeviceUsers() { return this.http.get<any[]>(`${this.baseUrl}/devices/sync-users`, { headers: this.headers() }); }
}
