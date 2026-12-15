import { lazy } from "react";
import { BrowserRouter as Router, Link, Navigate, Routes, Route } from "react-router-dom";
import "./App.css";

import RoutePage from "./routing/RoutePage.jsx";
import DmsProtectedRoute from "./auth/DmsProtectedRoute";
import { getStoredMedicalUser } from "./utils/authApi";

const PatientStatistics = lazy(() => import("./admin/PatientStatistics"));
const Login = lazy(() => import("./Login/Login"));
const MedicalDiagnosisAI = lazy(() => import("./User/khanhku"));
const MedicalRecordConfirmation = lazy(() => import("./User/vippoint"));
const EnhancedPatientStatistics = lazy(() => import("./User/endhaintstatics"));
const SmartDriverCockpit = lazy(() => import("./cockpit/SmartDriverCockpit.jsx"));
const DectionHand = lazy(() => import("./hand-dection/dectionhand"));
const VerifyPro = lazy(() => import("./verify/verifypro"));
const Khanhregister = lazy(() => import("./Khanhregister"));
const ADASSimulation = lazy(() => import("./adas/ADASSimulation"));
const DmsAdminEnrollment = lazy(() => import("./auth/DmsAdminEnrollment"));
const RoadDrivingDemo = lazy(() => import("./simulation/RoadDrivingDemo"));
const SmartDrivingPage = lazy(() => import("./smartDriving/SmartDrivingPage.jsx"));

function RequireAdmin({ children }) {
  const user = getStoredMedicalUser();
  const hasToken = Boolean(window.localStorage.getItem("token"));
  return hasToken && user?.role === "admin" ? children : <Navigate to="/login" replace />;
}

function App() {
  return (
    <Router>
      <Routes>
        <Route path="/" element={<RoutePage><Khanhregister /></RoutePage>} />
        <Route path="/login" element={<RoutePage><Login /></RoutePage>} />
        {/* Trang thống kê */}
        <Route path="/admin" element={<RequireAdmin><RoutePage><PatientStatistics /></RoutePage></RequireAdmin>} />
        {/* Trang Spam Detector */}
        <Route path="/spam" element={<RoutePage><MedicalDiagnosisAI /></RoutePage>} />

        <Route path="/test1" element={<RoutePage><MedicalRecordConfirmation /></RoutePage>} />
        {/* Trang Spam Detector */}
        <Route path="/test2" element={<RoutePage><EnhancedPatientStatistics /></RoutePage>} />
        {/* Trang Test 3 */}
        <Route path="/test3" element={<DmsProtectedRoute hideSessionBar><RoutePage><SmartDriverCockpit /></RoutePage></DmsProtectedRoute>} />
        {/* Trang Test 4 */}
        <Route path="/test4" element={<DmsProtectedRoute><RoutePage><DectionHand /></RoutePage></DmsProtectedRoute>} />
       {/* trang tesst cua verify pro */}
        <Route path="/verifypro" element={<RoutePage><VerifyPro /></RoutePage>} />

        <Route path="/test5" element={<DmsProtectedRoute hideSessionBar><RoutePage><SmartDriverCockpit setupOnly /></RoutePage></DmsProtectedRoute>} />
        <Route path="/adas-simulation" element={<DmsProtectedRoute><RoutePage><ADASSimulation /></RoutePage></DmsProtectedRoute>} />
        <Route path="/smart-driving" element={<DmsProtectedRoute hideSessionBar><RoutePage><SmartDrivingPage /></RoutePage></DmsProtectedRoute>} />
        <Route path="/dms/admin/enrollment" element={<RoutePage><DmsAdminEnrollment /></RoutePage>} />
        <Route
          path="/demo/road-driving"
          element={(
            <RoutePage>
              <RoadDrivingDemo />
            </RoutePage>
          )}
        />
        <Route path="*" element={(
          <main className="route-page-state" data-testid="route-not-found">
            <h1>Không tìm thấy trang</h1>
            <p>Đường dẫn này không tồn tại. Bạn có thể quay về cockpit để tiếp tục.</p>
            <Link to="/test3">Về cockpit DMS</Link>
          </main>
        )} />
      </Routes>
    </Router>
  );
}

export default App;
