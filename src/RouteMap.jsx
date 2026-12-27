// Which map draws a route: Google's when the build has a key that works, else OpenStreetMap. Live
// companion locations are drawn only on the OpenStreetMap one.
import React, { useEffect, useState } from 'react';
import TripRouteMap from './TripRouteMap';
import GoogleRouteMap from './google/GoogleRouteMap';
import { googleEnabled, onGoogleFailure } from './google/googleMaps';

export default function RouteMap(props) {
  const [, setFailures] = useState(0);
  useEffect(() => onGoogleFailure(() => setFailures((count) => count + 1)), []);
  return googleEnabled() && !props.live?.length ? <GoogleRouteMap {...props} /> : <TripRouteMap {...props} />;
}
