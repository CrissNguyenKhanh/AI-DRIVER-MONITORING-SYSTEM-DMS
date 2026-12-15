import { useCallback } from "react";
import DriverMonitorDMS from "../testdata/thucmuctest.jsx";
import ProductProvider from "../cockpit/ProductProvider.jsx";
import SmartDrivingCockpit from "./SmartDrivingCockpit.jsx";

/**
 * Reuses the exact single DriverMonitorDMS camera/FaceMesh/AI runtime and server auth ownership.
 * Never creates a second camera stream or duplicate inference workers.
 */
export default function SmartDrivingPage() {
  const render = useCallback((runtime) => <SmartDrivingCockpit runtime={runtime} />, []);
  return (
    <ProductProvider>
      <DriverMonitorDMS renderCockpit={render} />
    </ProductProvider>
  );
}
