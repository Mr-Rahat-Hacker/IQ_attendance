import { NgModule } from '@angular/core';
import { RouterModule, Routes } from '@angular/router';
import { LoginComponent } from './features/auth/login.component';
import { DashboardComponent } from './features/dashboard/dashboard.component';
import { UsersComponent } from './features/users/users.component';
import { ScannerComponent } from './features/scanner/scanner.component';
import { AttendanceComponent } from './features/attendance/attendance.component';
import { LeavesComponent } from './features/leaves/leaves.component';
import { ShiftsComponent } from './features/shifts/shifts.component';
import { DevicesComponent } from './features/devices/devices.component';
import { RoleGuard } from './core/guards/role.guard';

const routes: Routes = [
  { path: 'login', component: LoginComponent },
  {
    path: 'dashboard',
    component: DashboardComponent,
    canActivate: [RoleGuard],
    data: { roles: ['ADMIN', 'TEACHER', 'STUDENT'] }
  },
  {
    path: 'scanner',
    component: ScannerComponent,
    canActivate: [RoleGuard],
    data: { roles: ['ADMIN', 'TEACHER'] }
  },
  {
    path: 'attendance',
    component: AttendanceComponent,
    canActivate: [RoleGuard],
    data: { roles: ['ADMIN', 'TEACHER', 'STUDENT'] }
  },
  {
    path: 'leaves',
    component: LeavesComponent,
    canActivate: [RoleGuard],
    data: { roles: ['ADMIN', 'TEACHER', 'STUDENT'] }
  },
  {
    path: 'shifts',
    component: ShiftsComponent,
    canActivate: [RoleGuard],
    data: { roles: ['ADMIN', 'TEACHER', 'STUDENT'] }
  },
  {
    path: 'users',
    component: UsersComponent,
    canActivate: [RoleGuard],
    data: { roles: ['ADMIN', 'TEACHER'] }
  },
  {
    path: 'devices',
    component: DevicesComponent,
    canActivate: [RoleGuard],
    data: { roles: ['ADMIN'] }
  },
  { path: '', redirectTo: '/login', pathMatch: 'full' },
  { path: '**', redirectTo: '/dashboard' }
];

@NgModule({
  imports: [RouterModule.forRoot(routes)],
  exports: [RouterModule]
})
export class AppRoutingModule {}
