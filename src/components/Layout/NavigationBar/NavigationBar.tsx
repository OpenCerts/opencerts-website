import Link from "next/link";
import { useRouter } from "next/router";
import React from "react";

const navItems: { id: string; label: string; path: string }[] = [
  // {
  //   id: "collaborate",
  //   label: "Collaborate",
  //   path: "/collaborate",
  // },
  {
    id: "faq",
    label: "FAQ",
    path: "/faq",
  },
];

export const NavigationBar: React.FunctionComponent = () => {
  const router = useRouter();

  return (
    <nav className="flex-shrink-0 bg-navy py-6">
      <div className="container">
        <div className="flex flex-wrap items-center">
          <div className="w-2/5 sm:w-1/3 md:w-1/4 lg:w-1/6 mr-auto mb-6 md:mb-0">
            <Link href="/" className="font-poppins">
              <img src="/static/images/opencertslogo.svg" alt="OpenCerts" />
            </Link>
          </div>
          {navItems.map((n) => (
            <div className="w-full md:w-auto md:pl-8 mb-2 md:mb-0" key={n.id}>
              <Link href={n.path} className={`font-poppins ${router.pathname === n.path ? "text-white" : ""}`}>
                {n.label}
              </Link>
            </div>
          ))}
        </div>
      </div>
    </nav>
  );
};
