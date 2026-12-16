import { NgModule } from '@angular/core';
import { BrowserModule } from '@angular/platform-browser';
import { HttpClientModule } from '@angular/common/http';
import { FormsModule } from '@angular/forms';
import { AppRoutingModule } from './app-routing.module';

import { AppComponent } from './app.component';
import { LoginComponent } from './features/auth/login.component';
import { DashboardComponent } from './features/dashboard/dashboard.component';
import { AttendanceComponent } from './features/attendance/attendance.component';
import { UsersComponent } from './features/users/users.component';
import { ScannerComponent } from './features/scanner/scanner.component';
import { LeavesComponent } from './features/leaves/leaves.component';
import { ShiftsComponent } from './features/shifts/shifts.component';
import { DevicesComponent } from './features/devices/devices.component';

@NgModule({
  declarations: [
    AppComponent,
    LoginComponent,
    DashboardComponent,
    AttendanceComponent,
    UsersComponent,
    ScannerComponent,
    LeavesComponent,
    ShiftsComponent,
    DevicesComponent
  ],
  imports: [BrowserModule, HttpClientModule, FormsModule, AppRoutingModule],
  bootstrap: [AppComponent]
})
export class AppModule {}
