import { Navigate, Route, Routes } from 'react-router-dom';
import Layout from './components/shell/Layout';
import AdminApp from './admin/AdminApp';
import HomePage from './pages/home/HomePage';
import RolunkPage from './pages/rolunk/RolunkPage';
import TanacsadasPage from './pages/tanacsadas/TanacsadasPage';
import MentallyPage from './pages/mentally/MentallyPage';
import MvukPage from './pages/mvuk/MvukPage';
import FelnottkepzesPage from './pages/felnottkepzes/FelnottkepzesPage';
import ReferenciakPage from './pages/referenciak/ReferenciakPage';
import PalyazatokPage from './pages/palyazatok/PalyazatokPage';
import KapcsolatPage from './pages/kapcsolat/KapcsolatPage';
import JogiPage from './pages/jogi/JogiPage';
import NotFoundPage from './pages/NotFoundPage';

export default function App() {
  return (
    <Routes>
      <Route path="/admin/*" element={<AdminApp />} />

      <Route element={<Layout />}>
        <Route index element={<HomePage />} />
        <Route path="rolunk" element={<RolunkPage />} />
        <Route path="tanacsadas/*" element={<TanacsadasPage />} />
        <Route path="felnottkepzes/*" element={<FelnottkepzesPage />} />
        <Route path="referenciak" element={<ReferenciakPage />} />
        <Route path="palyazatok" element={<PalyazatokPage />} />
        <Route path="mentally" element={<MentallyPage />} />
        <Route path="mvuk" element={<MvukPage />} />
        <Route path="kapcsolat" element={<KapcsolatPage />} />
        <Route path="jogi/*" element={<JogiPage />} />

        <Route path="csapatunk" element={<Navigate to="/rolunk" replace />} />
        <Route path="magunkrol" element={<Navigate to="/rolunk" replace />} />
        <Route path="munkatarsaink" element={<Navigate to="/rolunk" replace />} />
        <Route path="felnottkepzesek/*" element={<Navigate to="/felnottkepzes" replace />} />
        <Route path="referenciaink" element={<Navigate to="/referenciak" replace />} />
        <Route path="referenciaink-2" element={<Navigate to="/referenciak" replace />} />
        <Route path="kapcsolatok" element={<Navigate to="/kapcsolat" replace />} />
        <Route path="szolgaltatasaink/*" element={<Navigate to="/tanacsadas" replace />} />
        <Route path="szolgaltatasok/*" element={<Navigate to="/tanacsadas" replace />} />
        <Route path="impresszum" element={<Navigate to="/jogi/impresszum" replace />} />
        <Route path="adatvedelem" element={<Navigate to="/jogi/adatvedelem" replace />} />

        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Routes>
  );
}
