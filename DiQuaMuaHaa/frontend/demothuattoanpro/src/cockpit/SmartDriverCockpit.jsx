import { useCallback } from "react";
import DriverMonitorDMS from "../testdata/thucmuctest.jsx";
import CockpitView from "./CockpitView.jsx";
import ProductProvider from "./ProductProvider.jsx";

/** Keep V5 camera/AI ownership; only the view and entry transactions change. */
export default function SmartDriverCockpit({ setupOnly = false }) {
  const render = useCallback(runtime => <CockpitView runtime={runtime} setupOnly={setupOnly} />, [setupOnly]);
  return <ProductProvider><DriverMonitorDMS renderCockpit={render} /></ProductProvider>;
}
