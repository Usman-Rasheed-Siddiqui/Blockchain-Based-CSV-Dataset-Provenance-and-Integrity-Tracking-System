import { Route, Routes } from 'react-router'
import RequireLogin from './auth/RequireLogin'
import About from './pages/About'
import ComingSoon from './pages/ComingSoon'
import Home from './pages/Home'
import Profile from './pages/Profile'
import SignIn from './pages/SignIn'
import Verify from './pages/Verify'
import Layout from './site/Layout'

function App() {
  return (
    <Routes>
      {/* the sign-in page is a full-screen page of its own: no shared header or footer */}
      <Route path="signin" element={<SignIn />} />

      {/* every other page sits inside Layout, which holds the shared header and footer */}
      <Route element={<Layout />}>
        <Route index element={<Home />} />
        <Route path="verify" element={<Verify />} />
        <Route path="about" element={<About />} />
        <Route
          path="profile"
          element={
            <RequireLogin>
              <Profile />
            </RequireLogin>
          }
        />
        <Route
          path="register"
          element={
            <RequireLogin>
              <ComingSoon
                first="Register"
                second="a dataset"
                text="Save your CSV's fingerprint on the blockchain so others can verify it. This page is being built next."
              />
            </RequireLogin>
          }
        />
        <Route
          path="*"
          element={
            <ComingSoon first="Page" second="not found" text="This page does not exist. Head back to the home page." />
          }
        />
      </Route>
    </Routes>
  )
}

export default App
